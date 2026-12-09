// =====================================================
// api.js — capa central de comunicacion con el backend
// y utilidades de seguridad. Todas las paginas del sitio
// deben cargar este archivo ANTES que cualquier otro JS.
// =====================================================

const API = (() => {
    // Ruta relativa: las pantallas y la API se sirven desde el mismo sitio (mismo puerto),
    // asi funciona igual con el perfil http (5004) y https (7035), sin problemas de CORS.
    const BASE_URL = "/api";

    const TOKEN_KEY = "fg_token";
    const USER_KEY = "fg_user";

    // ---------- Manejo de sesion ----------
    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getCurrentUser() {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
    }

    function setSession(token, user) {
        localStorage.setItem(TOKEN_KEY, token);
        localStorage.setItem(USER_KEY, JSON.stringify(user));
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
    }

    function isLoggedIn() {
        return !!getToken();
    }

    // ---------- Llamadas HTTP ----------
    // path ej: "/users/register" ; body es un objeto JS (se convierte a JSON)
    async function request(path, { method = "GET", body = null, auth = false } = {}) {
        const headers = { "Content-Type": "application/json" };

        if (auth) {
            const token = getToken();
            if (!token) throw new ApiError("No hay sesion iniciada.", 401);
            headers["Authorization"] = `Bearer ${token}`;
        }

        let response;
        try {
            response = await fetch(BASE_URL + path, {
                method,
                headers,
                body: body ? JSON.stringify(body) : undefined
            });
        } catch (networkErr) {
            // El servidor no respondio (apagado, CORS bloqueado, sin internet, etc)
            throw new ApiError("No se pudo conectar con el servidor. Verifica que la API este corriendo.", 0);
        }

        // Si la sesion expiro o el token es invalido, limpiamos para forzar login de nuevo
        if (response.status === 401 && auth) {
            clearSession();
        }

        let data = null;
        const text = await response.text();
        if (text) {
            try { data = JSON.parse(text); } catch { data = text; }
        }

        if (!response.ok) {
            const message = typeof data === "string" ? data : (data?.title || data?.message || "Ocurrio un error.");
            throw new ApiError(message, response.status, data);
        }

        return data;
    }

    class ApiError extends Error {
        constructor(message, status, data) {
            super(message);
            this.status = status;
            this.data = data;
        }
    }

    // ---------- Endpoints de Auth ----------
    async function register({ username, email, password }) {
        const data = await request("/users/register", { method: "POST", body: { username, email, password } });
        setSession(data.token, data.user);
        return data;
    }

    async function login({ email, password }) {
        const data = await request("/users/login", { method: "POST", body: { email, password } });
        setSession(data.token, data.user);
        return data;
    }

    // Sube un archivo con FormData (no usa Content-Type JSON: el navegador pone el boundary)
    async function upload(path, file) {
        const token = getToken();
        if (!token) throw new ApiError("No hay sesion iniciada.", 401);

        const fd = new FormData();
        fd.append("file", file);

        let response;
        try {
            response = await fetch(BASE_URL + path, {
                method: "POST",
                headers: { "Authorization": `Bearer ${token}` },
                body: fd
            });
        } catch {
            throw new ApiError("No se pudo conectar con el servidor. Verifica que la API este corriendo.", 0);
        }

        if (response.status === 401) clearSession();

        let data = null;
        const text = await response.text();
        if (text) {
            try { data = JSON.parse(text); } catch { data = text; }
        }

        if (!response.ok) {
            const message = typeof data === "string" ? data : (data?.title || data?.message || "Ocurrio un error.");
            throw new ApiError(message, response.status, data);
        }
        return data;
    }

    function logout() {
        clearSession();
    }

    return {
        request, upload, ApiError,
        getToken, getCurrentUser, isLoggedIn, clearSession,
        register, login, logout
    };
})();


// =====================================================
// Seguridad: proteccion contra XSS
// =====================================================
// REGLA DE ORO DE TODO EL FRONTEND:
// Cualquier texto que venga de un usuario (username, bio,
// titulo de post, comentario, nombre de grupo, etc.) NUNCA
// se inserta con innerHTML directo. Siempre pasa por
// escapeHtml() primero, o se usa textContent en vez de
// innerHTML (que es automaticamente seguro).
// =====================================================

function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    const div = document.createElement("div");
    div.textContent = String(str);
    return div.innerHTML;
}

// Helper para armar HTML con datos dinamicos de forma segura.
// Uso: safeHtml`<p>Hola ${username}</p>`  -> escapa automaticamente
// cada valor interpolado, dejando el resto del markup intacto.
function safeHtml(strings, ...values) {
    return strings.reduce((result, str, i) => {
        const value = values[i - 1];
        return result + (value !== undefined ? escapeHtml(value) : "") + str;
    });
}

// Sanitiza un valor antes de usarlo como atributo href/src, para
// evitar links tipo javascript:alert(1) escondidos en datos de usuario.
function safeUrl(url) {
    if (!url) return "#";
    const trimmed = String(url).trim();
    if (/^(https?:|\/|\.\/|mailto:)/i.test(trimmed)) return trimmed;
    return "#";
}


// =====================================================
// Video: validacion de enlaces y reproductor (feed + post)
// =====================================================
function parseVideoLink(raw) {
    let u;
    try { u = new URL(String(raw || "").trim()); } catch { return null; }
    if (u.protocol !== "https:") return null;

    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
    const parts = u.pathname.split("/").filter(Boolean);
    const SLUG = /^[A-Za-z0-9_-]{4,100}$/;

    let ytId = null;
    if (host === "youtu.be") ytId = parts[0];
    else if (host === "youtube.com") {
        if (parts[0] === "watch") ytId = u.searchParams.get("v");
        else if (["shorts", "embed", "live"].includes(parts[0])) ytId = parts[1];
    }
    if (ytId && /^[A-Za-z0-9_-]{11}$/.test(ytId)) {
        return { url: u.href, embed: `https://www.youtube-nocookie.com/embed/${ytId}` };
    }

    let clip = null;
    if (host === "clips.twitch.tv") clip = parts[0];
    else if (host === "twitch.tv" && parts[1] === "clip") clip = parts[2];
    if (clip && SLUG.test(clip)) {
        return {
            url: u.href,
            embed: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clip)}&parent=${encodeURIComponent(location.hostname)}&autoplay=false`
        };
    }

    if (host === "medal.tv") {
        const i = parts.indexOf("clips");
        const id = i >= 0 ? parts[i + 1] : (parts[0] === "clip" ? parts[1] : null);
        if (id && SLUG.test(id)) {
            return { url: u.href, embed: `https://medal.tv/clip/${encodeURIComponent(id)}` };
        }
    }
    return null;
}

function buildVideoPlayer(rawUrl, isSpoiler) {
    const wrap = document.createElement("div");
    wrap.className = "ig-gallery";
    const track = document.createElement("div");
    track.className = "ig-gallery-track";

    if (/^\/uploads\/videos\//i.test(rawUrl)) {
        const video = document.createElement("video");
        video.src = safeUrl(rawUrl);
        video.controls = true;
        video.preload = "metadata";
        video.playsInline = true;
        track.appendChild(video);
    } else {
        const info = parseVideoLink(rawUrl);
        if (info) {
            const frame = document.createElement("iframe");
            frame.src = info.embed;
            frame.title = "Video";
            frame.loading = "lazy";
            frame.allow = "fullscreen; picture-in-picture; encrypted-media";
            frame.allowFullscreen = true;
            frame.referrerPolicy = "strict-origin-when-cross-origin";
            frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
            track.appendChild(frame);
        } else {
            const link = document.createElement("a");
            link.href = safeUrl(rawUrl);
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.className = "btn";
            link.textContent = "▶ Ver video";
            track.style.cssText = "align-items:center;justify-content:center;";
            track.appendChild(link);
        }
    }
    wrap.appendChild(track);

    if (isSpoiler === true) {
        wrap.classList.add("is-spoiler");
        const overlay = document.createElement("button");
        overlay.type = "button";
        overlay.className = "spoiler-overlay";
        overlay.innerHTML = `<span class="spoiler-title">⚠ Spoiler</span><span>Haz clic para ver</span>`; // texto fijo
        overlay.addEventListener("click", () => {
            wrap.classList.remove("is-spoiler");
            overlay.remove();
        });
        wrap.appendChild(overlay);
    }
    return wrap;
}
