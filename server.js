э<!DOCTYPE html>
<html lang="ru">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
    <title>MolotGram</title>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
    <script src="/socket.io/socket.io.js"></script>
    <style>
        :root { --bg: #0f172a; --panel: #1e293b; --border: #334155; --text: #f8fafc; --muted: #94a3b8; --accent: #3b82f6; --danger: #ef4444; --success: #22c55e; }
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, sans-serif; -webkit-tap-highlight-color: transparent; }
        body { background: var(--bg); color: var(--text); height: 100vh; height: 100dvh; display: flex; overflow: hidden; font-size: 15px; }
        .hidden { display: none !important; }
        .flex { display: flex; } .items-center { align-items: center; } .text-center { text-align: center; }
        
        .avatar { width: 46px; height: 46px; border-radius: 50%; background: linear-gradient(135deg, var(--accent), #8b5cf6); display: flex; align-items: center; justify-content: center; font-weight: 600; color: white; overflow: hidden; flex-shrink: 0; position: relative; cursor: pointer; }
        .avatar img { width: 100%; height: 100%; object-fit: cover; }
        .online-dot { position: absolute; bottom: 0; right: 0; width: 12px; height: 12px; background: var(--success); border: 2px solid var(--panel); border-radius: 50%; display: none; }
        .is-online .online-dot { display: block; }

        .btn { padding: 12px 20px; border-radius: 10px; border: none; background: var(--accent); color: white; font-weight: 600; cursor: pointer; width: 100%; font-size: 16px; display: flex; align-items: center; justify-content: center; gap: 8px; }
        .btn:active { transform: scale(0.98); }
        .btn-icon { width: 42px; height: 42px; padding: 0; border-radius: 50%; background: transparent; border: 1px solid var(--border); color: var(--text); }
        .input-control { width: 100%; padding: 14px; border-radius: 10px; background: var(--bg); border: 1px solid var(--border); color: white; font-size: 16px; outline: none; margin-bottom: 12px; }
        .input-control:focus { border-color: var(--accent); }

        #auth-screen { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: var(--bg); padding: 20px; }
        .auth-box { background: var(--panel); padding: 30px; border-radius: 20px; width: 100%; max-width: 400px; border: 1px solid var(--border); }
        .tabs { display: flex; margin-bottom: 20px; border-bottom: 1px solid var(--border); }
        .tab { flex: 1; padding: 10px; text-align: center; cursor: pointer; color: var(--muted); font-weight: 600; }
        .tab.active { color: var(--accent); border-bottom: 2px solid var(--accent); }
        #auth-err { color: var(--danger); font-size: 13px; text-align: center; margin-top: 10px; }

        #app { display: flex; width: 100%; height: 100%; }
        #sidebar { width: 350px; background: var(--panel); border-right: 1px solid var(--border); display: flex; flex-direction: column; }
        .sidebar-header { padding: 15px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 10px; }
        #chat-list { flex: 1; overflow-y: auto; padding: 8px; }
        .chat-item { padding: 12px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
        .chat-item:hover, .chat-item.active { background: rgba(59,130,246,0.1); }
        .chat-details { flex: 1; min-width: 0; }
        .chat-name { font-weight: 600; font-size: 15px; display: flex; justify-content: space-between; }
        .chat-last { font-size: 13px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        #chat-area { flex: 1; display: flex; flex-direction: column; position: relative; background: var(--bg); }
        .chat-header { padding: 12px 20px; background: var(--panel); border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; }
        .messages { flex: 1; padding: 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
        .msg-wrap { display: flex; flex-direction: column; max-width: 80%; align-self: flex-start; }
        .msg-wrap.my { align-self: flex-end; align-items: flex-end; }
        .msg-bubble { padding: 10px 15px; border-radius: 16px; background: var(--panel); word-wrap: break-word; position: relative; }
        .msg-wrap.my .msg-bubble { background: var(--accent); color: white; border-bottom-right-radius: 4px; }
        .msg-wrap:not(.my) .msg-bubble { border-bottom-left-radius: 4px; }
        .msg-sender { font-size: 12px; font-weight: 600; color: var(--accent); margin-bottom: 4px; }
        .msg-time { font-size: 11px; color: rgba(255,255,255,0.6); text-align: right; margin-top: 4px; display: block; }
        .msg-reply { background: rgba(0,0,0,0.2); border-left: 3px solid #f59e0b; padding: 4px 8px; border-radius: 4px; margin-bottom: 5px; font-size: 12px; }
        .reactions { display: flex; gap: 4px; margin-top: 5px; flex-wrap: wrap; }
        .reaction { background: rgba(255,255,255,0.1); padding: 2px 8px; border-radius: 10px; font-size: 12px; cursor: pointer; }
        .reaction.active { background: rgba(59,130,246,0.3); }

        .input-area { padding: 15px 20px; background: var(--panel); border-top: 1px solid var(--border); display: flex; gap: 12px; align-items: center; }
        .input-area input { margin: 0; border-radius: 20px; padding: 14px 20px; }
        .send-btn { width: 50px; height: 50px; border-radius: 50%; padding: 0; flex-shrink: 0; }

        .modal { position: fixed; inset: 0; background: rgba(0,0,0,0.8); display: none; align-items: center; justify-content: center; z-index: 2000; padding: 20px; }
        .modal.active { display: flex; }
        .modal-content { background: var(--panel); width: 100%; max-width: 450px; padding: 25px; border-radius: 16px; border: 1px solid var(--border); max-height: 90vh; overflow-y: auto; }

        #ctx-menu { position: absolute; background: var(--panel); border: 1px solid var(--border); border-radius: 10px; display: none; z-index: 3000; flex-direction: column; min-width: 150px; box-shadow: 0 10px 25px rgba(0,0,0,0.5); }
        .ctx-item { padding: 12px 15px; cursor: pointer; font-size: 14px; display: flex; align-items: center; gap: 10px; }
        .ctx-item:hover { background: rgba(128,128,128,0.1); }
        .ctx-emojis { display: flex; justify-content: space-around; padding: 10px; border-bottom: 1px solid var(--border); font-size: 20px; }

        #call-screen { position: fixed; inset: 0; background: #000; z-index: 5000; display: flex; flex-direction: column; align-items: center; justify-content: center; }
        #remote-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
        #local-video { position: absolute; bottom: 30px; right: 30px; width: 120px; height: 160px; border-radius: 10px; border: 2px solid var(--accent); object-fit: cover; transform: scaleX(-1); z-index: 5001; }
        .end-btn { position: absolute; bottom: 50px; width: 65px; height: 65px; border-radius: 50%; border: none; background: var(--danger); color: white; font-size: 24px; z-index: 5002; cursor: pointer; }

        @media (max-width: 768px) {
            #sidebar { width: 100%; }
            #chat-area { position: absolute; inset: 0; transform: translateX(100%); transition: 0.3s; background: var(--bg); z-index: 100; }
            #chat-area.open { transform: translateX(0); }
            .back-btn { display: flex !important; }
        }
        .back-btn { display: none; background: none; border: none; color: white; font-size: 20px; cursor: pointer; }
    </style>
</head>
<body>

    <div id="auth-screen">
        <div class="auth-box">
            <h2 style="text-align: center; margin-bottom: 20px; color: var(--accent);">MolotGram</h2>
            <div class="tabs">
                <div class="tab active" onclick="switchTab('login')" id="tab-login">Вход</div>
                <div class="tab" onclick="switchTab('reg')" id="tab-reg">Регистрация</div>
            </div>
            <div id="form-login">
                <input type="email" id="login-email" class="input-control" placeholder="Email">
                <input type="password" id="login-pass" class="input-control" placeholder="Пароль">
                <button class="btn" onclick="handleLogin()">Войти</button>
            </div>
            <div id="form-reg" class="hidden">
                <input type="text" id="reg-name" class="input-control" placeholder="Имя">
                <input type="text" id="reg-user" class="input-control" placeholder="username" oninput="validateUsername(this.value)">
                <div id="user-status" style="font-size: 12px; margin-top: -6px; margin-bottom: 10px;"></div>
                <input type="email" id="reg-email" class="input-control" placeholder="Email">
                <input type="password" id="reg-pass" class="input-control" placeholder="Пароль">
                <button class="btn" onclick="handleRegister()">Создать</button>
            </div>
            <div id="auth-err"></div>
        </div>
    </div>

    <div id="app" class="hidden">
        <div id="sidebar">
            <div class="sidebar-header">
                <div class="avatar" id="my-avatar"></div>
                <div style="flex:1"><h4 id="my-name"></h4><p id="my-user" style="font-size:12px;color:var(--muted)"></p></div>
                <button class="btn btn-icon" onclick="openModal('search-modal')"><i class="fas fa-search"></i></button>
                <button class="btn btn-icon" onclick="openModal('create-modal')" style="color:var(--accent)"><i class="fas fa-plus"></i></button>
                <button class="btn btn-icon" onclick="openModal('settings-modal')"><i class="fas fa-cog"></i></button>
            </div>
            <div id="chat-list"></div>
        </div>

        <div id="chat-area">
            <div class="chat-header">
                <div class="flex" style="align-items:center; gap:10px">
                    <button class="back-btn" onclick="closeChat()"><i class="fas fa-arrow-left"></i></button>
                    <div class="avatar" id="chat-avatar"></div>
                    <div><h4 id="chat-name"></h4><p id="chat-status" style="font-size:12px;color:var(--accent)"></p></div>
                </div>
                <button class="btn btn-icon" id="call-btn" style="display:none; color:var(--success)" onclick="startCall()"><i class="fas fa-phone"></i></button>
            </div>
            <div class="messages" id="messages"></div>
            <div class="input-area hidden" id="input-area">
                <input type="text" id="msg-input" class="input-control" placeholder="Сообщение..." onkeypress="if(event.key==='Enter') sendMessage()">
                <button class="btn send-btn" onclick="sendMessage()"><i class="fas fa-paper-plane"></i></button>
            </div>
        </div>
    </div>

    <div id="ctx-menu">
        <div class="ctx-emojis">
            <span onclick="react('👍')">👍</span><span onclick="react('❤️')">❤️</span><span onclick="react('🔥')">🔥</span><span onclick="react('😂')">😂</span>
        </div>
        <div class="ctx-item" onclick="replyTo()"><i class="fas fa-reply"></i> Ответить</div>
        <div class="ctx-item" onclick="deleteMsg()" style="color:var(--danger)"><i class="fas fa-trash"></i> Удалить</div>
    </div>

    <div class="modal" id="search-modal">
        <div class="modal-content">
            <h3 style="text-align:center;margin-bottom:15px;">Поиск</h3>
            <input type="text" class="input-control" placeholder="Поиск..." oninput="searchUsers(this.value)">
            <div id="search-results" style="max-height:200px;overflow-y:auto;"></div>
            <button class="btn" style="background:transparent;color:var(--muted);margin-top:10px;" onclick="closeModal('search-modal')">Закрыть</button>
        </div>
    </div>

    <div class="modal" id="create-modal">
        <div class="modal-content">
            <h3 style="text-align:center;margin-bottom:15px;">Создать</h3>
            <button class="btn" style="margin-bottom:10px; background:#8b5cf6;" onclick="createGroup('group')"><i class="fas fa-users"></i> Группа</button>
            <button class="btn" style="margin-bottom:20px; background:#ec4899;" onclick="createGroup('channel')"><i class="fas fa-bullhorn"></i> Канал</button>
            <button class="btn" style="background:transparent; color:var(--muted);" onclick="closeModal('create-modal')">Отмена</button>
        </div>
    </div>

    <div class="modal" id="settings-modal">
        <div class="modal-content">
            <h3 style="text-align:center;margin-bottom:15px;">Настройки</h3>
            <div style="display:flex; gap:5px; margin-bottom:15px; border-bottom:1px solid var(--border);">
                <div class="tab active" onclick="switchSettingsTab('profile', this)" style="flex:1; padding:10px; text-align:center; cursor:pointer;">Профиль</div>
                <div class="tab" onclick="switchSettingsTab('sessions', this)" style="flex:1; padding:10px; text-align:center; cursor:pointer;">Сессии</div>
            </div>
            <div id="tab-profile">
                <div class="text-center" style="margin-bottom:15px;">
                    <div class="avatar" id="settings-avatar" style="width:80px; height:80px; font-size:32px; margin:0 auto; cursor:pointer;" onclick="document.getElementById('avatar-input').click()"></div>
                    <input type="file" id="avatar-input" accept="image/*" style="display:none;" onchange="handleAvatarUpload(event)">
                    <div style="font-size:12px; color:var(--muted); margin-top:8px;">Нажми, чтобы сменить</div>
                </div>
                <input type="text" id="settings-name" class="input-control" placeholder="Имя">
                <input type="text" id="settings-bio" class="input-control" placeholder="О себе">
                <button class="btn" onclick="saveSettings()">Сохранить</button>
            </div>
            <div id="tab-sessions" class="hidden">
                <div id="sessions-list" style="max-height:300px; overflow-y:auto; margin-bottom:15px;"></div>
            </div>
            <button class="btn" style="background:transparent;color:var(--danger);margin-top:15px;" onclick="logout()">Выйти</button>
            <button class="btn" style="background:transparent;color:var(--muted);margin-top:5px;" onclick="closeModal('settings-modal')">Закрыть</button>
        </div>
    </div>

    <div id="call-screen" class="hidden">
        <video id="remote-video" autoplay playsinline></video>
        <video id="local-video" autoplay playsinline muted></video>
        <button class="end-btn" onclick="endCall()"><i class="fas fa-phone-slash"></i></button>
    </div>

    <script>
        const API = window.location.origin;
        const socket = io(API);
        let state = { user: null, chats: [], currentChat: null };
        let ctxMsgId = null;
        let replyToMsg = null;

        const $ = (id) => document.getElementById(id);
        const getAvatar = (name, img) => img ? `<img src="${img}">` : (name ? name[0].toUpperCase() : '?');
        const formatTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        window.addEventListener('load', () => {
            const savedUser = localStorage.getItem('molot_user');
            if (savedUser) { try { state.user = JSON.parse(savedUser); initApp(); } catch (e) {} }
        });

        function switchTab(tab) {
            $('auth-err').innerText = '';
            $('tab-login').classList.toggle('active', tab === 'login');
            $('tab-reg').classList.toggle('active', tab === 'reg');
            $('form-login').classList.toggle('hidden', tab !== 'login');
            $('form-reg').classList.toggle('hidden', tab !== 'reg');
        }

        let checkTimer;
        function validateUsername(val) {
            const status = $('user-status');
            clearTimeout(checkTimer);
            if (val.length === 0) { status.innerText = ''; return; }
            if (!/^[a-zA-Z0-9_]{5,32}$/.test(val)) {
                status.style.color = 'var(--danger)';
                status.innerText = 'Только англ. буквы и цифры (от 5 символов)';
                return;
            }
            status.style.color = 'var(--accent)';
            status.innerText = 'Проверка...';
            checkTimer = setTimeout(async () => {
                const res = await fetch(`${API}/api/auth/check-username/${val}`);
                const data = await res.json();
                status.style.color = data.available ? 'var(--success)' : 'var(--danger)';
                status.innerText = data.available ? '✅ Свободен' : '❌ Занят';
            }, 400);
        }

        async function handleRegister() {
            const name = $('reg-name').value.trim();
            const user = $('reg-user').value.trim();
            const email = $('reg-email').value.trim();
            const pass = $('reg-pass').value;
            if (!name || !user || !email || !pass) return $('auth-err').innerText = 'Заполните все поля';
            if (!/^[a-zA-Z0-9_]{5,32}$/.test(user)) return $('auth-err').innerText = 'Неверный формат юзернейма';

            $('auth-err').style.color = 'var(--accent)';
            $('auth-err').innerText = 'Создание...';
            const res = await fetch(`${API}/api/auth/register`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ name, username: user, email, password: pass }) });
            const data = await res.json();
            if (data.success) {
                $('auth-err').style.color = 'var(--success)';
                $('auth-err').innerText = 'Успешно! Войдите.';
                switchTab('login');
                $('login-email').value = email;
            } else { $('auth-err').innerText = data.error; }
        }

        async function handleLogin() {
            const email = $('login-email').value.trim();
            const pass = $('login-pass').value;
            if (!email || !pass) return $('auth-err').innerText = 'Заполните поля';
            $('auth-err').style.color = 'var(--accent)';
            $('auth-err').innerText = 'Загрузка...';
            const res = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ email, password: pass }) });
            const data = await res.json();
            if (data.success) {
                state.user = data.user;
                localStorage.setItem('molot_user', JSON.stringify(data.user));
                localStorage.setItem('molot_session_id', data.sessionId);
                initApp();
            } else { $('auth-err').innerText = data.error; }
        }

        function logout() {
            if(confirm('Выйти?')) { localStorage.removeItem('molot_user'); localStorage.removeItem('molot_session_id'); location.reload(); }
        }

        function initApp() {
            $('auth-screen').style.display = 'none';
            $('app').classList.remove('hidden');
            $('my-name').innerText = state.user.name;
            $('my-user').innerText = '@' + state.user.username;
            $('my-avatar').innerHTML = getAvatar(state.user.name, state.user.avatar);
            socket.emit("user_connected", state.user.email);
            loadChats();
            setInterval(loadChats, 3000);
        }

        socket.on("update_online_status", (data) => {
            if (state.currentChat && state.currentChat.type === 'private') {
                const partnerEmail = state.currentChat.members.find(m => m !== state.user.email);
                if (partnerEmail === data.email) {
                    const statusEl = $('chat-status');
                    if (data.isOnline) { statusEl.innerText = 'В сети'; statusEl.style.color = 'var(--success)'; }
                    else { statusEl.innerText = 'Был(а) недавно'; statusEl.style.color = 'var(--muted)'; }
                }
            }
            loadChats();
        });

        async function loadChats() {
            const res = await fetch(`${API}/api/chats/${state.user.email}`);
            state.chats = await res.json();
            $('chat-list').innerHTML = state.chats.map(c => {
                const lastMsg = c.lastMessage ? (c.lastMessage.text || 'Медиа') : 'Нет сообщений';
                const icon = c.type === 'group' ? '👥 ' : (c.type === 'channel' ? '📢 ' : '');
                return `<div class="chat-item ${state.currentChat?.id === c.id ? 'active' : ''}" onclick="openChat('${c.id}')">
                    <div class="avatar ${c.isOnline ? 'is-online' : ''}">${getAvatar(c.name, c.avatar)}<div class="online-dot"></div></div>
                    <div class="chat-details"><div class="chat-name">${icon}${c.name}</div><div class="chat-last">${lastMsg}</div></div>
                </div>`;
            }).join('');
        }

        function openChat(id) {
            state.currentChat = state.chats.find(c => c.id === id);
            if(!state.currentChat) return;
            $('chat-area').classList.add('open');
            const icon = state.currentChat.type === 'group' ? '👥 ' : (state.currentChat.type === 'channel' ? '📢 ' : '');
            $('chat-name').innerText = icon + state.currentChat.name;
            $('chat-avatar').innerHTML = getAvatar(state.currentChat.name, state.currentChat.avatar);
            $('call-btn').style.display = state.currentChat.type === 'private' ? 'block' : 'none';
            $('input-area').classList.remove('hidden');
            loadMessages();
        }

        function closeChat() { $('chat-area').classList.remove('open'); state.currentChat = null; loadChats(); }

        async function loadMessages() {
            if (!state.currentChat) return;
            const res = await fetch(`${API}/api/messages/${state.currentChat.id}`);
            const data = await res.json();
            state.currentChat.messages = data.messages;
            const container = $('messages');
            const isBottom = container.scrollHeight - container.scrollTop <= container.clientHeight + 100;

            container.innerHTML = data.messages.map(m => {
                const isMy = m.senderEmail === state.user.email;
                let reactHtml = '';
                for(let e in (m.reactions || {})) {
                    if(m.reactions[e].length > 0) {
                        const active = m.reactions[e].includes(state.user.email) ? 'active' : '';
                        reactHtml += `<div class="reaction ${active}" onclick="quickReact('${m.id}', '${e}')">${e} ${m.reactions[e].length}</div>`;
                    }
                }
                return `<div class="msg-wrap ${isMy ? 'my' : ''}">
                    <div class="msg-bubble" oncontextmenu="showCtx(event, '${m.id}'); return false;">
                        ${!isMy ? `<div class="msg-sender">${m.senderName}</div>` : ''}
                        ${m.replyTo ? `<div class="msg-reply"><b>${m.replyTo.senderName}</b><br>${m.replyTo.text}</div>` : ''}
                        <div>${m.text || 'Медиа'}</div>
                        <div class="reactions">${reactHtml}</div>
                        <span class="msg-time">${formatTime(m.timestamp)}</span>
                    </div>
                </div>`;
            }).join('');
            if (isBottom) container.scrollTop = container.scrollHeight;
        }

        async function sendMessage() {
            const input = $('msg-input');
            const text = input.value.trim();
            if (!text || !state.currentChat) return;
            input.value = '';
            input.placeholder = 'Сообщение...';
            await fetch(`${API}/api/messages/send`, {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ chatId: state.currentChat.id, senderEmail: state.user.email, text, replyTo: replyToMsg })
            });
            replyToMsg = null;
            loadMessages();
            loadChats();
        }

        function showCtx(e, id) {
            e.preventDefault(); ctxMsgId = id;
            const menu = $('ctx-menu');
            menu.style.display = 'flex';
            menu.style.left = Math.min(e.pageX, window.innerWidth - 160) + 'px';
            menu.style.top = Math.min(e.pageY, window.innerHeight - 150) + 'px';
        }
        document.addEventListener('click', (e) => { if (!$('ctx-menu').contains(e.target)) $('ctx-menu').style.display = 'none'; });

        async function quickReact(msgId, emoji) {
            await fetch(`${API}/api/messages/react`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ chatId: state.currentChat.id, messageId: msgId, email: state.user.email, emoji }) });
            loadMessages();
        }
        async function react(emoji) { quickReact(ctxMsgId, emoji); $('ctx-menu').style.display = 'none'; }
        
        function replyTo() {
            const msg = state.currentChat.messages.find(m => m.id === ctxMsgId);
            if (msg) {
                replyToMsg = { senderName: msg.senderName, text: msg.text || 'Медиа' };
                $('msg-input').placeholder = `Ответ ${msg.senderName}...`;
                $('msg-input').focus();
            }
            $('ctx-menu').style.display = 'none';
        }

        async function deleteMsg() {
            if (!confirm('Удалить?')) return;
            await fetch(`${API}/api/messages/delete`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ chatId: state.currentChat.id, messageId: ctxMsgId, email: state.user.email }) });
            $('ctx-menu').style.display = 'none';
            loadMessages();
        }

        async function searchUsers(val) {
            if (!val) return $('search-results').innerHTML = '';
            const res = await fetch(`${API}/api/users/search?q=${val}`);
            const users = await res.json();
            $('search-results').innerHTML = users.map(u => `
                <div style="padding:10px; border-bottom:1px solid var(--border); cursor:pointer;" onclick="startChat('${u.email}')">
                    <b>${u.name}</b> <span style="color:var(--muted); font-size:12px;">@${u.username}</span>
                </div>
            `).join('');
        }

        async function startChat(email) {
            const res = await fetch(`${API}/api/chats/create-private`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ creatorEmail: state.user.email, targetEmail: email }) });
            const data = await res.json();
            closeModal('search-modal'); await loadChats(); openChat(data.chatId);
        }

        async function createGroup(type) {
            const name = prompt(`Название ${type === 'group' ? 'группы' : 'канала'}:`);
            if (!name) return;
            const res = await fetch(`${API}/api/chats/create-group`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ creatorEmail: state.user.email, type, name }) });
            const data = await res.json();
            if (data.success) { closeModal('create-modal'); await loadChats(); openChat(data.chatId); }
        }

        function openModal(id) { 
            if(id === 'settings-modal') {
                $('settings-name').value = state.user.name;
                $('settings-bio').value = state.user.bio || '';
                $('settings-avatar').innerHTML = getAvatar(state.user.name, state.user.avatar);
            }
            $(id).classList.add('active'); 
        }
        function closeModal(id) { $(id).classList.remove('active'); }

        function switchSettingsTab(tab, el) {
            document.querySelectorAll('#settings-modal .tab').forEach(t => t.classList.remove('active'));
            el.classList.add('active');
            $('tab-profile').classList.toggle('hidden', tab !== 'profile');
            $('tab-sessions').classList.toggle('hidden', tab !== 'sessions');
            if (tab === 'sessions') loadSessions();
        }

        function handleAvatarUpload(e) {
            const reader = new FileReader();
            reader.onload = (ev) => {
                const img = new Image();
                img.onload = () => {
                    const canvas = document.createElement('canvas');
                    canvas.width = 120; canvas.height = 120;
                    canvas.getContext('2d').drawImage(img, 0, 0, 120, 120);
                    const b64 = canvas.toDataURL('image/jpeg', 0.8);
                    $('settings-avatar').innerHTML = `<img src="${b64}">`;
                    $('settings-avatar').dataset.img = b64;
                };
                img.src = ev.target.result;
            };
            reader.readAsDataURL(e.target.files[0]);
        }

        async function saveSettings() {
            const name = $('settings-name').value;
            const bio = $('settings-bio').value;
            const avatar = $('settings-avatar').dataset.img;
            const res = await fetch(`${API}/api/profile/update`, { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ email: state.user.email, name, bio, avatar }) });
            const data = await res.json();
            if(data.success) {
                state.user = data.user;
                localStorage.setItem('molot_user', JSON.stringify(state.user));
                $('my-name').innerText = state.user.name;
                $('my-avatar').innerHTML = getAvatar(state.user.name, state.user.avatar);
                closeModal('settings-modal');
            }
        }

        async function loadSessions() {
            const res = await fetch(`${API}/api/sessions/${state.user.email}`);
            const sessions = await res.json();
            $('sessions-list').innerHTML = sessions.map(s => `
                <div style="padding:10px; background:var(--bg); border-radius:8px; margin-bottom:8px; border-left:3px solid var(--accent);">
                    <div>${s.device}</div>
                    <div style="font-size:11px; color:var(--muted)">IP: ${s.ip} | ${new Date(s.createdAt).toLocaleString()}</div>
                </div>
            `).join('');
        }

        // --- ЗВОНКИ ---
        let localStream = null;
        const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
        peer.ontrack = (e) => { $('remote-video').srcObject = e.streams[0]; };

        async function startCall() {
            const partner = state.currentChat.members.find(m => m !== state.user.email);
            try {
                localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                $('local-video').srcObject = localStream;
                localStream.getTracks().forEach(t => peer.addTrack(t, localStream));
                $('call-screen').classList.remove('hidden');
                const offer = await peer.createOffer();
                await peer.setLocalDescription(offer);
                socket.emit("call_user", { userToCall: partner, signalData: offer, from: state.user.email, name: state.user.name });
            } catch(e) { alert("Разрешите камеру"); }
        }

        function endCall() {
            if (localStream) localStream.getTracks().forEach(t => t.stop());
            peer.close();
            $('call-screen').classList.add('hidden');
            setTimeout(() => location.reload(), 1000);
        }

        socket.on("incoming_call", async (data) => {
            if (confirm(`Звонок от ${data.name}. Принять?`)) {
                localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
                $('local-video').srcObject = localStream;
                localStream.getTracks().forEach(t => peer.addTrack(t, localStream));
                $('call-screen').classList.remove('hidden');
                await peer.setRemoteDescription(new RTCSessionDescription(data.signal));
                const answer = await peer.createAnswer();
                await peer.setLocalDescription(answer);
                socket.emit("answer_call", { signal: answer, to: data.from });
            } else { socket.emit("end_call", { to: data.from }); }
        });

        socket.on("call_accepted", async (signal) => { await peer.setRemoteDescription(new RTCSessionDescription(signal)); });
        socket.on("call_ended", () => endCall());
    </script>
</body>
</html>