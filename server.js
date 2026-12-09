const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require("socket.io");
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = "SuperSecretMolotKey123"; // твой ключ

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname)));

const db = {
    users: {},
    chats: {},
    messages: {},
    sessions: {},
    onlineUsers: {},
    logs: []
};

const getTimestamp = () => Date.now();
const sanitizeHTML = (str) => {
    if (!str) return '';
    return str.toString().replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
};

const logAction = (type, message, email = 'System') => {
    db.logs.push({ id: uuidv4(), type, message, email, timestamp: getTimestamp() });
    if (db.logs.length > 1000) db.logs.shift();
};

const findUser = (email) => db.users[email];
const findUserByUsername = (un) => Object.values(db.users).find(u => u.username === un.replace('@', '').toLowerCase());

function getIP(req) {
    const fwd = req.headers['x-forwarded-for'];
    return fwd ? fwd.split(',')[0].trim() : req.socket.remoteAddress || 'Неизвестно';
}

function parseDevice(ua) {
    if (!ua) return 'Неизвестное устройство';
    if (/iPhone/i.test(ua)) return '📱 iPhone';
    if (/iPad/i.test(ua)) return '📱 iPad';
    if (/Android/i.test(ua) && /Chrome/i.test(ua)) return '📱 Android (Chrome)';
    if (/Android/i.test(ua)) return '📱 Android';
    if (/Windows/i.test(ua) && /Chrome/i.test(ua)) return '💻 Windows (Chrome)';
    if (/Windows/i.test(ua)) return '💻 Windows';
    if (/Mac/i.test(ua) && /Chrome/i.test(ua)) return '💻 Mac (Chrome)';
    if (/Mac/i.test(ua)) return '💻 Mac';
    if (/Linux/i.test(ua)) return '💻 Linux';
    return '🌐 Браузер';
}

// SOCKET.IO
io.on("connection", (socket) => {
    socket.on("user_connected", (email) => {
        if (findUser(email)) {
            db.onlineUsers[email] = socket.id;
            db.users[email].isOnline = true;
            db.users[email].lastSeen = getTimestamp();
            io.emit("update_online_status", { email, isOnline: true });
        }
    });

    socket.on("call_user", (data) => {
        const s = db.onlineUsers[data.userToCall];
        if (s) io.to(s).emit("incoming_call", { signal: data.signalData, from: data.from, name: data.name });
    });
    socket.on("answer_call", (data) => {
        const s = db.onlineUsers[data.to];
        if (s) io.to(s).emit("call_accepted", data.signal);
    });
    socket.on("end_call", (data) => {
        const s = db.onlineUsers[data.to];
        if (s) io.to(s).emit("call_ended");
    });

    socket.on("disconnect", () => {
        let disconnectedEmail = null;
        for (const [email, sid] of Object.entries(db.onlineUsers)) {
            if (sid === socket.id) {
                disconnectedEmail = email;
                delete db.onlineUsers[email];
                break;
            }
        }
        if (disconnectedEmail && db.users[disconnectedEmail]) {
            db.users[disconnectedEmail].isOnline = false;
            db.users[disconnectedEmail].lastSeen = getTimestamp();
            io.emit("update_online_status", { email: disconnectedEmail, isOnline: false, lastSeen: getTimestamp() });
        }
    });
});

// АВТОРИЗАЦИЯ
app.get('/api/auth/check-username/:username', (req, res) => {
    const clean = req.params.username.replace('@', '').toLowerCase();
    if (!/^[a-zA-Z0-9_]{5,32}$/.test(clean)) {
        return res.json({ available: false, error: 'Только англ. буквы, цифры и _ (5-32)' });
    }
    res.json({ available: !findUserByUsername(clean) });
});

app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;
        if (!email || !password || !name || !username) return res.status(400).json({ error: 'Заполните все поля' });
        if (findUser(email)) return res.status(400).json({ error: 'Почта занята' });

        const cleanUn = username.replace('@', '').toLowerCase();
        if (!/^[a-zA-Z0-9_]{5,32}$/.test(cleanUn)) return res.status(400).json({ error: 'Неверный формат юзернейма' });
        if (findUserByUsername(cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });

        db.users[email] = {
            email, password, name: sanitizeHTML(name), username: cleanUn,
            bio: 'В сети MolotGram', avatar: null, stars: 100, theme: 'dark',
            isOnline: false, lastSeen: getTimestamp(), createdAt: getTimestamp()
        };

        const savedId = `saved_${email}`;
        db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [email] };
        db.messages[savedId] = [];

        logAction('register', `Новый пользователь @${cleanUn}`, email);
        res.status(201).json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;
        const user = findUser(email);
        if (!user || user.password !== password) return res.status(401).json({ error: 'Неверная почта или пароль' });

        const sessionId = uuidv4();
        db.sessions[sessionId] = {
            id: sessionId, email,
            ip: getIP(req),
            device: parseDevice(req.headers['user-agent']),
            createdAt: getTimestamp(), lastActive: getTimestamp()
        };

        logAction('login', `Вход с ${parseDevice(req.headers['user-agent'])}`, email);
        res.json({ success: true, user, sessionId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});
// ==========================================
// ПРОФИЛЬ И СЕССИИ
// ==========================================
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, bio, avatar, theme } = req.body;
        const user = findUser(email);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (name) user.name = sanitizeHTML(name);
        if (bio !== undefined) user.bio = sanitizeHTML(bio);
        if (avatar !== undefined) user.avatar = avatar; // Base64 картинка
        if (theme) user.theme = theme;

        logAction('profile', 'Обновление профиля', email);
        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка профиля' });
    }
});

app.get('/api/sessions/:email', (req, res) => {
    try {
        const userSessions = Object.values(db.sessions)
            .filter(s => s.email === req.params.email)
            .sort((a, b) => b.lastActive - a.lastActive);
        res.json(userSessions);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки сессий' });
    }
});

app.post('/api/sessions/terminate', (req, res) => {
    try {
        const { sessionId } = req.body;
        if (db.sessions[sessionId]) {
            delete db.sessions[sessionId];
            res.json({ success: true });
        } else {
            res.status(404).json({ error: 'Сессия не найдена' });
        }
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/sessions/terminate-all', (req, res) => {
    try {
        const { email, exceptSessionId } = req.body;
        let count = 0;
        for (const [sid, s] of Object.entries(db.sessions)) {
            if (s.email === email && sid !== exceptSessionId) {
                delete db.sessions[sid];
                count++;
            }
        }
        res.json({ success: true, count });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// ==========================================
// ГЛОБАЛЬНЫЙ ПОИСК
// ==========================================
app.get('/api/users/search', (req, res) => {
    try {
        const q = req.query.q?.replace('@', '').toLowerCase();
        if (!q || q.length < 2) return res.json([]);
        
        const results = Object.values(db.users)
            .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
            .slice(0, 20)
            .map(u => ({ 
                email: u.email, 
                name: u.name, 
                username: u.username, 
                avatar: u.avatar, 
                isOnline: u.isOnline 
            }));
        res.json(results);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка поиска' });
    }
});

// ==========================================
// ЧАТЫ (ЛИЧНЫЕ)
// ==========================================
app.get('/api/chats/:email', (req, res) => {
    try {
        const email = req.params.email;
        const myChats = Object.values(db.chats).filter(c => c.members.includes(email));
        
        const formatted = myChats.map(c => {
            const msgs = db.messages[c.id] || [];
            const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
            let chatData = { ...c, lastMessage: lastMsg };

            // Для личных чатов подтягиваем данные собеседника
            if (c.type === 'private') {
                const partnerEmail = c.members.find(m => m !== email);
                const partner = findUser(partnerEmail);
                if (partner) {
                    chatData.name = partner.name;
                    chatData.avatar = partner.avatar;
                    chatData.isOnline = partner.isOnline;
                    chatData.lastSeen = partner.lastSeen;
                    chatData.username = partner.username;
                } else {
                    chatData.name = 'Удален';
                }
            }
            return chatData;
        });

        // Сортируем по времени последнего сообщения
        formatted.sort((a, b) => {
            const tA = a.lastMessage ? a.lastMessage.timestamp : 0;
            const tB = b.lastMessage ? b.lastMessage.timestamp : 0;
            return tB - tA;
        });

        res.json(formatted);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки чатов' });
    }
});

app.post('/api/chats/create-private', (req, res) => {
    try {
        const { creatorEmail, targetEmail } = req.body;
        if (!findUser(creatorEmail) || !findUser(targetEmail)) return res.status(404).json({ error: 'Юзер не найден' });
        if (creatorEmail === targetEmail) return res.status(400).json({ error: 'Нельзя создать чат с самим собой' });

        const chatId = [creatorEmail, targetEmail].sort().join('_');
        
        if (!db.chats[chatId]) {
            db.chats[chatId] = { 
                id: chatId, 
                type: 'private', 
                members: [creatorEmail, targetEmail] 
            };
            db.messages[chatId] = [];
            logAction('chat', 'Создан личный чат', creatorEmail);
        }
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// ==========================================
// ГРУППЫ И КАНАЛЫ
// ==========================================
app.post('/api/chats/create-group', (req, res) => {
    try {
        const { creatorEmail, type, name } = req.body;
        if (!findUser(creatorEmail) || !name) return res.status(400).json({ error: 'Ошибка данных' });

        const chatId = `chat_${uuidv4()}`;
        db.chats[chatId] = { 
            id: chatId, 
            type: type || 'group', 
            name: sanitizeHTML(name), 
            avatar: null,
            members: [creatorEmail], 
            admins: [creatorEmail] 
        };
        db.messages[chatId] = [];
        
        logAction('chat', `Создан ${type} ${name}`, creatorEmail);
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/chats/add-member', (req, res) => {
    try {
        const { chatId, userEmail, targetEmail } = req.body;
        const chat = db.chats[chatId];
        
        if (!chat) return res.status(404).json({ error: 'Чат не найден' });
        if (!chat.admins.includes(userEmail)) return res.status(403).json({ error: 'Вы не админ' });
        if (!findUser(targetEmail)) return res.status(404).json({ error: 'Юзер не найден' });
        
        if (!chat.members.includes(targetEmail)) {
            chat.members.push(targetEmail);
            db.messages[chatId].push({ 
                id: uuidv4(), 
                type: 'system', 
                text: `Пользователь ${findUser(targetEmail).name} добавлен в чат`, 
                timestamp: getTimestamp() 
            });
        }
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});
// ==========================================
// СООБЩЕНИЯ (ОТПРАВКА, ПОЛУЧЕНИЕ)
// ==========================================
app.get('/api/messages/:chatId', (req, res) => {
    try {
        const chatId = req.params.chatId;
        const requester = req.query.email;
        
        if (!db.chats[chatId]) return res.status(404).json({ error: 'Чат не найден' });

        const msgs = db.messages[chatId] || [];
        
        // Отмечаем сообщения как прочитанные, если зашел не автор
        if (requester) {
            msgs.forEach(m => {
                if (m.senderEmail && m.senderEmail !== requester) {
                    m.isRead = true;
                }
            });
        }

        res.json({ chat: db.chats[chatId], messages: msgs });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки сообщений' });
    }
});

app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text, type, media, replyTo } = req.body;
        const chat = db.chats[chatId];
        const user = findUser(senderEmail);

        if (!chat || !user) return res.status(404).json({ error: 'Ошибка данных' });
        
        // Проверка прав для каналов (писать могут только админы)
        if (chat.type === 'channel' && !chat.admins.includes(senderEmail)) {
            return res.status(403).json({ error: 'В канале могут писать только админы' });
        }

        const newMessage = {
            id: uuidv4(),
            senderEmail: senderEmail,
            senderName: user.name,
            senderAvatar: user.avatar,
            text: text ? sanitizeHTML(text) : null,
            type: type || 'text', // text, image, voice, system
            media: media || null, // Base64 строка для картинок/голосовых
            replyTo: replyTo || null, // Объект сообщения, на которое отвечают
            reactions: {}, // { "👍": ["email1", "email2"] }
            timestamp: getTimestamp(),
            isRead: false,
            isEdited: false
        };

        if (!db.messages[chatId]) db.messages[chatId] = [];
        db.messages[chatId].push(newMessage);

        // Ограничение истории (последние 2000 сообщений на чат)
        if (db.messages[chatId].length > 2000) {
            db.messages[chatId].shift();
        }

        logAction('message', `Новое сообщение в ${chatId}`, senderEmail);
        res.status(201).json({ success: true, message: newMessage });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка отправки' });
    }
});

app.post('/api/messages/delete', (req, res) => {
    try {
        const { chatId, messageId, email } = req.body;
        const msgs = db.messages[chatId];
        if (!msgs) return res.status(404).json({ error: 'Нет сообщений' });

        const msgIndex = msgs.findIndex(m => m.id === messageId);
        if (msgIndex === -1) return res.status(404).json({ error: 'Сообщение не найдено' });

        const msg = msgs[msgIndex];
        const chat = db.chats[chatId];
        
        // Удалять могут только авторы или админы чата/канала
        if (msg.senderEmail !== email && !chat.admins?.includes(email)) {
            return res.status(403).json({ error: 'Нет прав на удаление' });
        }

        msgs.splice(msgIndex, 1);
        logAction('message', `Удалено сообщение`, email);
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка удаления' });
    }
});

app.post('/api/messages/react', (req, res) => {
    try {
        const { chatId, messageId, email, emoji } = req.body;
        const msgs = db.messages[chatId];
        if (!msgs) return res.status(404).json({ error: 'Нет чата' });

        const msg = msgs.find(m => m.id === messageId);
        if (!msg) return res.status(404).json({ error: 'Нет сообщения' });

        if (!msg.reactions) msg.reactions = {};
        if (!msg.reactions[emoji]) msg.reactions[emoji] = [];

        const userIndex = msg.reactions[emoji].indexOf(email);
        if (userIndex === -1) {
            // Ставим реакцию
            msg.reactions[emoji].push(email);
        } else {
            // Убираем реакцию
            msg.reactions[emoji].splice(userIndex, 1);
            if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
        }

        res.json({ success: true, reactions: msg.reactions });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка реакции' });
    }
});

// ==========================================
// АДМИНКА (Логи и Выдача Звезд)
// ==========================================
app.get('/api/admin/logs/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) {
        return res.status(403).json({ error: 'Доступ запрещен' });
    }
    res.json(db.logs);
});

app.post('/api/admin/give-stars', (req, res) => {
    try {
        const { adminToken, targetEmail, amount } = req.body;
        if (adminToken !== ADMIN_TOKEN) {
            return res.status(403).json({ error: 'Вы не Дуров' });
        }

        const user = findUser(targetEmail);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        user.stars = (user.stars || 0) + parseInt(amount);
        logAction('admin', `Начислено ${amount} звезд`, targetEmail);
        
        res.json({ success: true, newBalance: user.stars });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка начисления' });
    }
});

app.get('/api/admin/users/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) {
        return res.status(403).json({ error: 'Доступ запрещен' });
    }
    const safeUsers = Object.values(db.users).map(u => ({
        email: u.email,
        name: u.name,
        username: u.username,
        stars: u.stars,
        isOnline: u.isOnline
    }));
    res.json(safeUsers);
});

// ==========================================
// РАЗДАЧА СТАТИКИ И ЗАПУСК СЕРВЕРА
// ==========================================
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));

// Слушаем порт (ДОЛЖНО БЫТЬ ТОЛЬКО ОДИН РАЗ В КОНЦЕ ФАЙЛА)
server.listen(PORT, () => {
    console.log(`===========================================`);
    console.log(`[MOLOTGRAM] Сервер успешно запущен на порту ${PORT}`);
    console.log(`[MOLOTGRAM] Панель Админа: /admin`);
    console.log(`[MOLOTGRAM] Клиент: /client`);
    console.log(`===========================================`);
});