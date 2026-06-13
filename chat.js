const STORAGE_KEY = "chatSessions";
const CURRENT_SESSION_KEY = "chatSessionId";
const API_BASE = (function () {
  const origin = window.location.origin;
  if (origin && origin !== "null" && origin.startsWith("http")) {
    return origin;
  }
  return "http://localhost:3000";
})();

const chatBox = document.getElementById("chatBox");
const userInput = document.getElementById("userInput");
const sendBtn = document.getElementById("sendBtn");
const newChatBtn = document.getElementById("newChatBtn");
const status = document.getElementById("status");
const messageCount = document.getElementById("messageCount");
const chatList = document.getElementById("chatList");

let sessions = loadSessions();
let sessionId = localStorage.getItem(CURRENT_SESSION_KEY);
let currentSession = null;

window.addEventListener("load", async () => {
  initSessions();
  await checkHealth();
  userInput.focus();
});

async function checkHealth() {
  try {
    const response = await fetch(`${API_BASE}/api/health`);
    if (response.ok) {
      updateStatus("Ready", "ready");
    } else {
      updateStatus("Server error", "error");
      console.error("Health check failed:", response.status, response.statusText);
    }
  } catch (error) {
    updateStatus(`Connection failed: ${error.message}`, "error");
    console.error("Health check error:", error);
  }
}

function initSessions() {
  if (!sessionId || !sessions[sessionId]) {
    createSession();
  } else {
    loadSession(sessionId);
  }
}

function loadSessions() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
  } catch (error) {
    return {};
  }
}

function saveSessions() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

function createSession() {
  const id = `session_${Date.now()}`;
  sessions[id] = {
    id,
    title: "New chat",
    messages: [],
    updatedAt: Date.now(),
  };
  sessionId = id;
  currentSession = sessions[id];
  localStorage.setItem(CURRENT_SESSION_KEY, sessionId);
  saveSessions();
  renderSidebar();
  renderChat();
}

function loadSession(id) {
  if (!sessions[id]) return;
  sessionId = id;
  currentSession = sessions[id];
  localStorage.setItem(CURRENT_SESSION_KEY, sessionId);
  renderSidebar();
  renderChat();
}

function clearSession(id) {
  const session = sessions[id];
  if (!session) return;
  session.messages = [];
  session.title = "New chat";
  session.updatedAt = Date.now();
  if (id === sessionId) {
    currentSession = session;
    renderChat();
  }
  saveSessions();
  renderSidebar();
}

function deleteSession(id) {
  if (!sessions[id]) return;
  delete sessions[id];
  if (id === sessionId) {
    const remaining = Object.keys(sessions);
    if (remaining.length) {
      loadSession(remaining[0]);
    } else {
      createSession();
    }
  } else {
    renderSidebar();
  }
  saveSessions();
}

function renderSidebar() {
  chatList.innerHTML = "";
  const sorted = Object.values(sessions).sort((a, b) => b.updatedAt - a.updatedAt);
  sorted.forEach((session) => {
    const item = document.createElement("div");
    item.className = `chat-item${session.id === sessionId ? " active" : ""}`;

    const titleButton = document.createElement("button");
    titleButton.className = "chat-item-button";
    titleButton.type = "button";
    titleButton.textContent = session.title || "New chat";
    titleButton.addEventListener("click", () => loadSession(session.id));

    const actions = document.createElement("div");
    actions.className = "chat-item-actions";

    const menuButton = document.createElement("button");
    menuButton.className = "chat-item-menu-button";
    menuButton.type = "button";
    menuButton.textContent = "⋯";
    actions.appendChild(menuButton);

    const dropdown = document.createElement("div");
    dropdown.className = "chat-item-dropdown";

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.textContent = "Clear chat";
    clearBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      clearSession(session.id);
      dropdown.classList.remove("open");
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.textContent = "Delete chat";
    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      deleteSession(session.id);
      dropdown.classList.remove("open");
    });

    dropdown.appendChild(clearBtn);
    dropdown.appendChild(deleteBtn);
    actions.appendChild(dropdown);

    menuButton.addEventListener("click", (event) => {
      event.stopPropagation();
      document.querySelectorAll(".chat-item-dropdown.open").forEach((menu) => {
        if (menu !== dropdown) {
          menu.classList.remove("open");
        }
      });
      dropdown.classList.toggle("open");
    });

    item.appendChild(titleButton);
    item.appendChild(actions);
    chatList.appendChild(item);
  });
}

window.addEventListener("click", () => {
  document.querySelectorAll(".chat-item-dropdown.open").forEach((menu) => {
    menu.classList.remove("open");
  });
});

function renderChat() {
  chatBox.innerHTML = "";
  if (!currentSession || currentSession.messages.length === 0) {
    chatBox.innerHTML = `
      <div class="welcome-message">
        <h2>Welcome</h2>
        <p>Start a new chat or choose a saved conversation from the sidebar.</p>
      </div>
    `;
    updateMessageCount(0);
    return;
  }

  currentSession.messages.forEach((message) => {
    displayMessage(message.content, message.role);
  });
  updateMessageCount(currentSession.messages.length);
}

async function sendMessage() {
  const message = userInput.value.trim();
  if (!message) return;

  userInput.disabled = true;
  sendBtn.disabled = true;
  updateStatus("Sending...", "loading");

  const welcome = chatBox.querySelector(".welcome-message");
  if (welcome) welcome.remove();

  addMessage({ role: "user", content: message });
  renderChat();
  userInput.value = "";

  const loadingId = showLoadingIndicator();

  try {
    const response = await fetch(`${API_BASE}/api/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message,
        sessionId,
        mode: "chat",
        history: currentSession ? currentSession.messages.slice(0, -1) : [],
      }),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const errorText = data?.details || data?.error || response.statusText;
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    removeLoadingIndicator(loadingId);

    if (data.error) {
      addMessage({ role: "assistant", content: `Error: ${data.error}` });
      updateStatus("Error", "error");
      renderChat();
    } else {
      animateAssistantResponse(data.reply);
      updateStatus("Ready", "ready");
    }
  } catch (error) {
    console.error("Error:", error);
    removeLoadingIndicator(loadingId);
    addMessage({
      role: "assistant",
      content: `Failed to connect to server. Error: ${error.message}`,
    });
    updateStatus("Error", "error");
    renderChat();
  } finally {
    userInput.disabled = false;
    sendBtn.disabled = false;
    userInput.focus();
  }
}

function showLoadingIndicator() {
  const messageDiv = document.createElement("div");
  messageDiv.className = "message assistant loading-indicator";
  const id = `loading_${Date.now()}`;
  messageDiv.id = id;

  const contentDiv = document.createElement("div");
  contentDiv.className = "message-content";
  
  for (let i = 0; i < 3; i++) {
    const dot = document.createElement("div");
    dot.className = "loading-dot";
    contentDiv.appendChild(dot);
  }

  messageDiv.appendChild(contentDiv);
  chatBox.appendChild(messageDiv);
  chatBox.scrollTop = chatBox.scrollHeight;
  return id;
}

function animateAssistantResponse(responseText) {
  if (!currentSession) createSession();

  const sanitizedText = sanitizeAssistantText(responseText);

  const message = {
    role: "assistant",
    content: sanitizedText,
    timestamp: Date.now(),
  };
  currentSession.messages.push(message);
  currentSession.updatedAt = Date.now();
  currentSession.title = getSessionTitle(currentSession);
  saveSessions();
  renderSidebar();

  const messageDiv = displayMessage("", "assistant", true);
  const contentDiv = messageDiv.querySelector(".message-content");
  const timeDiv = messageDiv.querySelector(".message-time");

  // Parse full markdown into a temp container
  const temp = document.createElement("div");
  temp.innerHTML = marked.parse(sanitizedText);

  // Collect blocks: for lists, break into individual <li> entries
  const blocks = [];
  temp.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) return;
    if (node.tagName === "UL" || node.tagName === "OL") {
      const listShell = node.cloneNode(false);
      blocks.push({ type: "list-start", el: listShell });
      node.querySelectorAll("li").forEach((li) => {
        blocks.push({ type: "li", el: li.cloneNode(true), shell: listShell });
      });
    } else {
      blocks.push({ type: "block", el: node.cloneNode(true) });
    }
  });

  let blockIndex = 0;

  const animateNextBlock = () => {
    if (blockIndex >= blocks.length) {
      if (timeDiv) {
        timeDiv.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        timeDiv.style.opacity = "0";
        timeDiv.style.transition = "opacity 0.3s ease";
        requestAnimationFrame(() => requestAnimationFrame(() => (timeDiv.style.opacity = "1")));
      }
      saveSessions();
      updateMessageCount(currentSession.messages.length);
      chatBox.scrollTop = chatBox.scrollHeight;
      return;
    }

    const block = blocks[blockIndex++];

    if (block.type === "list-start") {
      contentDiv.appendChild(block.el);
      animateNextBlock();
      return;
    }

    if (block.type === "li") {
      const li = block.el;
      li.style.opacity = "0";
      block.shell.appendChild(li);
      chatBox.scrollTop = chatBox.scrollHeight;
      typewriteElement(li, animateNextBlock);
      return;
    }

    // Regular block
    const el = block.el;
    el.style.opacity = "0";
    contentDiv.appendChild(el);
    chatBox.scrollTop = chatBox.scrollHeight;
    typewriteElement(el, animateNextBlock);
  };

  animateNextBlock();
}

function typewriteElement(el, onDone) {
  const textNodes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeValue.trim()) textNodes.push(node);
  }

  const originals = textNodes.map((n) => n.nodeValue);
  textNodes.forEach((n) => (n.nodeValue = ""));

  el.style.transition = "opacity 0.15s ease";
  requestAnimationFrame(() => requestAnimationFrame(() => (el.style.opacity = "1")));

  if (textNodes.length === 0) {
    setTimeout(onDone, 40);
    return;
  }

  let ni = 0;
  let wi = 0;
  const SPEED = 22;

  const tick = () => {
    if (ni >= textNodes.length) { onDone(); return; }
    const words = originals[ni].split(/(\s+)/);
    if (wi < words.length) {
      textNodes[ni].nodeValue += words[wi++];
      chatBox.scrollTop = chatBox.scrollHeight;
      setTimeout(tick, SPEED);
    } else {
      ni++; wi = 0;
      setTimeout(tick, SPEED);
    }
  };

  tick();
}

function removeLoadingIndicator(id) {
  const element = document.getElementById(id);
  if (element) element.remove();
}

function addMessage(message) {
  if (!currentSession) createSession();
  const entry = {
    ...message,
    content: message.content,
    timestamp: Date.now(),
  };
  currentSession.messages.push(entry);
  currentSession.updatedAt = Date.now();
  currentSession.title = getSessionTitle(currentSession);
  saveSessions();
  renderSidebar();
}

function getSessionTitle(session) {
  const firstUser = session.messages.find((msg) => msg.role === "user");
  if (firstUser) {
    return firstUser.content.length > 24 ? `${firstUser.content.slice(0, 24)}...` : firstUser.content;
  }
  return "New chat";
}

function sanitizeAssistantText(text) {
  let cleaned = text.replace(/\r\n?/g, "\n");

  // Replace ALL inline • occurrences with newline + bullet, no matter what precedes them
  cleaned = cleaned.replace(/\s*•\s*/g, "\n\n• ");

  // Replace inline * used as bullets (before bold ** or plain text, not inside *word*)
  cleaned = cleaned.replace(/\s+\*\s+(?=\*{1,2}\S|\S)/g, "\n\n* ");

  // Collapse 3+ newlines to 2
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");

  return cleaned.trim();
}

function displayMessage(text, role, append = true) {
  const messageDiv = document.createElement("div");
  messageDiv.className = `message ${role}`;

  const contentDiv = document.createElement("div");
  contentDiv.className = "message-content";

  if (role === "assistant") {
    contentDiv.innerHTML = marked.parse(sanitizeAssistantText(text));
  } else {
    contentDiv.textContent = text;
  }

  messageDiv.appendChild(contentDiv);

  const timeDiv = document.createElement("div");
  timeDiv.className = "message-time";
  timeDiv.textContent = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  messageDiv.appendChild(timeDiv);

  if (append) chatBox.appendChild(messageDiv);
  return messageDiv;
}

function createNewChat() {
  if (currentSession && currentSession.messages.length > 0) {
    saveSessions();
  }
  createSession();
}

function updateStatus(text, type = "ready") {
  status.textContent = text;
  status.className = "status";
  status.classList.add(type);
}

function updateMessageCount(count) {
  messageCount.textContent = count > 0 ? `Messages: ${count}` : "";
}

sendBtn.addEventListener("click", sendMessage);
newChatBtn.addEventListener("click", createNewChat);

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

function setQuickPrompt(text) {
  userInput.value = text;
  userInput.focus();
}