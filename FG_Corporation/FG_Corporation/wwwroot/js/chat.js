// =====================================================
// chat.js — pantalla "Chat" (mensajes directos 1 a 1)
// APIs: GET /chat/conversations, POST /chat/conversations,
//       GET /chat/conversations/{id}/messages,
//       POST /chat/conversations/{id}/messages,
//       DELETE /chat/messages/{id}
// No hay tiempo real (sin SignalR): se actualiza con polling cada POLL_MS.
// =====================================================

document.addEventListener("DOMContentLoaded", async () => {
    const me = Shell.requireLogin();
    if (!me) return;
    Shell.setupNavbar(me);

    const { el, showToast } = Shell;
    const POLL_MS = 5000;
    const MAX_LEN = 1000;

    const layout = document.getElementById("chat-layout");
    const convListEl = document.getElementById("chat-conv-list");
    const emptyEl = document.getElementById("chat-empty");
    const threadEl = document.getElementById("chat-thread");
    const messagesEl = document.getElementById("chat-messages");
    const peerNameEl = document.getElementById("chat-peer-name");
    const peerAvatarEl = document.getElementById("chat-peer-avatar");

    let conversations = [];
    let currentConv = null;   // conversacion abierta (objeto de la lista)
    let messages = [];
    let signature = "";       // firma de los mensajes pintados: evita repintar si no hay cambios
    let pollTimer = null;
    let polling = false;

    function formatDate(value) {
        // La API devuelve fechas UTC sin "Z": se fuerza para que el navegador las pase a hora local
        const iso = /Z|[+-]\d\d:\d\d$/.test(value) ? value : value + "Z";
        return new Date(iso).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
    }

    function handleAuthError(err) {
        if (err.status !== 401) return false;
        showToast("Tu sesion expiro. Inicia sesion de nuevo.", true);
        setTimeout(() => { window.location.href = "index.html"; }, 1200);
        return true;
    }

    function initial(name) {
        return (name.charAt(0) || "?").toUpperCase();
    }

    // ---------- Lista de conversaciones ----------
    function buildConv(c) {
        const row = el("div", "chat-conv" + (currentConv && currentConv.id === c.id ? " active" : ""));
        row.appendChild(el("div", "avatar-badge", initial(c.otherUser.username)));

        const main = el("div", "chat-conv-main");
        main.appendChild(el("div", "chat-conv-name", c.otherUser.username));
        const last = c.lastMessage ? (c.lastMessageIsMine ? "Tu: " : "") + c.lastMessage : "Sin mensajes todavia";
        main.appendChild(el("div", "chat-conv-last", last));
        row.appendChild(main);

        if (c.unreadCount > 0) row.appendChild(el("span", "pill accent", String(c.unreadCount)));

        row.addEventListener("click", () => openConversation(c));
        return row;
    }

    function renderConversations() {
        convListEl.innerHTML = "";
        if (conversations.length === 0) {
            Shell.showState(convListEl, "Sin conversaciones", "Inicia una con el boton «Nuevo chat».");
            return;
        }
        conversations.forEach(c => convListEl.appendChild(buildConv(c)));
    }

    async function loadConversations(silent) {
        if (!silent) Shell.showState(convListEl, "Cargando...", "Un momento por favor.");
        try {
            conversations = await API.request("/chat/conversations", { auth: true });
            if (currentConv) {
                const fresh = conversations.find(c => c.id === currentConv.id);
                if (fresh) currentConv = fresh;
            }
            renderConversations();
        } catch (err) {
            if (handleAuthError(err)) return;
            if (!silent) Shell.showState(convListEl, "No se pudieron cargar las conversaciones", err.message || "Intenta de nuevo.");
        }
    }

    // ---------- Mensajes ----------
    function nearBottom() {
        return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 80;
    }

    function messageNode(m) {
        const mine = m.sender.id === me.id;
        const wrap = el("div", "chat-msg" + (mine ? " mine" : ""));
        wrap.appendChild(el("div", "chat-bubble", m.content)); // textContent: seguro

        const meta = el("div", "chat-meta", formatDate(m.sentAt) + (mine && m.readAt ? " · Visto" : ""));
        if (Shell.canDeleteOwned(m.sender.id, me)) {
            const del = el("button", "link-btn", "Eliminar");
            del.type = "button";
            del.addEventListener("click", async () => {
                del.disabled = true;
                if (await Shell.deleteOwned("message", { id: m.id, name: m.content })) {
                    messages = messages.filter(x => x.id !== m.id);
                    renderMessages(true);
                    loadConversations(true);
                } else {
                    del.disabled = false;
                }
            });
            meta.appendChild(del);
        }
        wrap.appendChild(meta);
        return wrap;
    }

    function sign(list) {
        return list.map(m => `${m.id}:${m.readAt ? 1 : 0}`).join(",");
    }

    function renderMessages(forceScroll) {
        const stick = forceScroll || nearBottom();
        signature = sign(messages);
        messagesEl.innerHTML = "";
        if (messages.length === 0) {
            Shell.showState(messagesEl, "Sin mensajes", "Escribe el primer mensaje de la conversacion.");
            return;
        }
        messages.forEach(m => messagesEl.appendChild(messageNode(m)));
        if (stick) messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    async function loadMessages(silent) {
        if (!currentConv) return;
        const convId = currentConv.id;
        if (!silent) Shell.showState(messagesEl, "Cargando...", "Un momento por favor.");
        try {
            const list = await API.request(`/chat/conversations/${convId}/messages`, { auth: true });
            if (!currentConv || currentConv.id !== convId) return; // el usuario cambio de conversacion
            if (silent && sign(list) === signature) return;       // nada nuevo: no se repinta
            messages = list;
            renderMessages(!silent);
        } catch (err) {
            if (handleAuthError(err)) return;
            if (!silent) {
                const msg = err.status === 404 ? "Esa conversacion ya no existe." : (err.message || "Intenta de nuevo.");
                Shell.showState(messagesEl, "No se pudieron cargar los mensajes", msg);
            }
        }
    }

    function showChatError(message) {
        const a = document.getElementById("chat-alert");
        a.textContent = message; // textContent: seguro
        a.className = "alert error";
    }

    function clearChatError() {
        const a = document.getElementById("chat-alert");
        a.className = "alert";
        a.textContent = "";
    }

    async function openConversation(conv) {
        currentConv = conv;
        messages = [];
        signature = "";
        clearChatError();
        emptyEl.hidden = true;
        threadEl.hidden = false;
        layout.classList.add("thread-open");
        peerNameEl.textContent = conv.otherUser.username;
        peerAvatarEl.textContent = initial(conv.otherUser.username);
        renderConversations();
        await loadMessages(false);
        if (currentConv && currentConv.id === conv.id) {
            document.getElementById("chat-input").focus();
            loadConversations(true); // el backend marco como leidos: se actualiza el contador
        }
    }

    function closeConversation() {
        currentConv = null;
        threadEl.hidden = true;
        emptyEl.hidden = false;
        layout.classList.remove("thread-open");
        renderConversations();
    }

    document.getElementById("chat-back").addEventListener("click", closeConversation);

    // ---------- Enviar mensaje ----------
    const form = document.getElementById("chat-form");
    const input = document.getElementById("chat-input");
    const sendBtn = document.getElementById("chat-send");

    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!currentConv) return;
        const content = input.value.trim();
        if (!content) return showChatError("Escribe un mensaje.");
        if (content.length > MAX_LEN) return showChatError(`El mensaje no puede pasar de ${MAX_LEN} caracteres.`);

        const convId = currentConv.id;
        sendBtn.disabled = true;
        try {
            const created = await API.request(`/chat/conversations/${convId}/messages`, {
                method: "POST", auth: true, body: { content }
            });
            input.value = "";
            clearChatError();
            if (currentConv && currentConv.id === convId) {
                messages.push(created);
                renderMessages(true);
            }
            loadConversations(true);
        } catch (err) {
            if (!handleAuthError(err)) showChatError(err.message || "No se pudo enviar el mensaje.");
        } finally {
            sendBtn.disabled = false;
            input.focus();
        }
    });

    // Enter envia; Shift+Enter hace salto de linea
    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            form.requestSubmit();
        }
    });

    // ---------- Modal: nuevo chat ----------
    const modal = document.getElementById("chat-modal");
    const modalForm = document.getElementById("chat-modal-form");
    const modalAlert = document.getElementById("chat-modal-alert");
    const modalSubmit = document.getElementById("chat-modal-submit");
    const usernameInput = document.getElementById("chat-username");

    function openModal() {
        modalAlert.className = "alert";
        modalAlert.textContent = "";
        modal.classList.add("open");
        usernameInput.focus();
    }
    function closeModal() {
        modal.classList.remove("open");
        modalForm.reset();
    }

    document.getElementById("new-chat-btn").addEventListener("click", openModal);
    document.getElementById("chat-modal-cancel").addEventListener("click", closeModal);
    modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    function showModalError(message) {
        modalAlert.textContent = message; // textContent: seguro
        modalAlert.className = "alert error";
    }

    // Abre (o reutiliza) la conversacion con un usuario y la muestra
    async function startConversation(body) {
        const conv = await API.request("/chat/conversations", { method: "POST", auth: true, body });
        const i = conversations.findIndex(c => c.id === conv.id);
        if (i >= 0) conversations[i] = conv; else conversations.unshift(conv);
        await openConversation(conv);
    }

    modalForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const username = usernameInput.value.trim();
        if (!username) return showModalError("Escribe el nombre de usuario.");
        if (username.length > 50) return showModalError("El nombre de usuario no puede pasar de 50 caracteres.");

        modalSubmit.disabled = true;
        try {
            await startConversation({ username });
            closeModal();
        } catch (err) {
            if (!handleAuthError(err)) showModalError(err.message || "No se pudo abrir el chat.");
        } finally {
            modalSubmit.disabled = false;
        }
    });

    // ---------- Actualizacion periodica ----------
    async function poll() {
        if (polling || document.hidden) return;
        polling = true;
        try {
            await loadConversations(true);
            if (currentConv) await loadMessages(true);
        } finally {
            polling = false;
        }
    }
    pollTimer = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
    window.addEventListener("pagehide", () => clearInterval(pollTimer));

    // ---------- Inicio ----------
    Shell.showState(emptyEl, "Elige una conversacion", "Selecciona un chat de la lista o inicia uno nuevo.");
    await loadConversations(false);

    // chat.html?user=ID abre directamente el chat con ese usuario
    const targetUser = Shell.queryInt("user");
    if (targetUser) {
        history.replaceState(null, "", "chat.html");
        try {
            await startConversation({ userId: targetUser });
        } catch (err) {
            if (!handleAuthError(err)) showToast(err.message || "No se pudo abrir el chat.", true);
        }
    }
});
