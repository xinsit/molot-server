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
const ADMIN_TOKEN = "SuperSecretMolotKey123";

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));

// ==========================================
// БАЗА ДАННЫХ (IN-MEMORY)
// ==========================================
const db = {
    users: {},       // email -> user object
    chats: {},       // chatId -> chat object
    messages: {},    // chatId -> array of messages
    logs: [],        // Логи для админки
    onlineUsers: {}  // email -> socket.id
};

// ==========================================
// УТИЛИТЫ
// ==========================================
const getTimestamp = () => Date.now();

const sanitizeHTML = (str) => {
    if (!str) return '';
    return str.toString()
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
};

const logAction = (type, message, email = 'System') => {
    const logEntry = { id: uuidv4(), type, message, email, timestamp: getTimestamp() };
    db.logs.push(logEntry);
    if (db.logs.length > 1000) db.logs.shift();
    console.log(`[LOG] [${type.toUpperCase()}] ${email}: ${message}`);
};

const findUser = (email) => db.users[email];
const findUserByUsername = (un) => Object.values(db.users).find(u => u.username === un.replace('@', '').toLowerCase());

// ==========================================
// СИГНАЛЬНЫЙ СЕРВЕР (Socket.io) + ОНЛАЙН СТАТУС
// ==========================================
io.on("connection", (socket) => {
    console.log(`[SOCKET] Connect: ${socket.id}`);

    socket.on("user_connected", (email) => {
        if (db.users[email]) {
            db.onlineUsers[email] = socket.id;
            db.users[email].isOnline = true;
            db.users[email].lastSeen = getTimestamp();
            io.emit("update_online_status", { email, isOnline: true });
            console.log(`[ONLINE] ${email} is now online`);
        }
    });

    socket.on("call_user", (data) => {
        const targetSocket = db.onlineUsers[data.userToCall];
        if (targetSocket) {
            io.to(targetSocket).emit("incoming_call", { 
                signal: data.signalData, 
                from: data.from, 
                name: data.name,
                avatar: data.avatar
            });
        }
    });

    socket.on("answer_call", (data) => {
        const targetSocket = db.onlineUsers[data.to];
        if (targetSocket) {
            io.to(targetSocket).emit("call_accepted", data.signal);
        }
    });

    socket.on("end_call", (data) => {
        const targetSocket = db.onlineUsers[data.to];
        if (targetSocket) {
            io.to(targetSocket).emit("call_ended");
        }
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
            console.log(`[OFFLINE] ${disconnectedEmail} disconnected`);
        }
    });
});
// ==========================================
// API: АВТОРИЗАЦИЯ
// ==========================================
app.get('/api/auth/check-username/:username', (req, res) => {
    const clean = req.params.username.replace('@', '').toLowerCase();
    if (clean.length < 5) return res.json({ available: false, error: 'Минимум 5 символов' });
    const isTaken = findUserByUsername(clean);
    res.json({ available: !isTaken });
});

app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;
        if (!email || !password || !name || !username) return res.status(400).json({ error: 'Заполните все поля' });
        if (findUser(email)) return res.status(400).json({ error: 'Почта занята' });

        const cleanUn = username.replace('@', '').toLowerCase();
        if (cleanUn.length < 5) return res.status(400).json({ error: 'Юзернейм от 5 символов' });
        if (findUserByUsername(cleanUn)) return res.status(400).json({ error: 'Юзернейм занят' });

        db.users[email] = {
            email, password, name: sanitizeHTML(name), username: cleanUn,
            bio: 'Я в MolotGram!', avatar: null, stars: 100, 
            theme: 'dark', isOnline: false, lastSeen: getTimestamp(), createdAt: getTimestamp()
        };

        // Создаем "Избранное" для каждого юзера
        const savedId = `saved_${email}`;
        db.chats[savedId] = { id: savedId, type: 'saved', name: 'Избранное', members: [email] };
        db.messages[savedId] = [];

        logAction('register', `Регистрация @${cleanUn}`, email);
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
        
        logAction('login', `Вход в систему`, email);
        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ==========================================
// API: ПРОФИЛЬ И ПОИСК
// ==========================================
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, bio, avatar, theme } = req.body;
        const user = findUser(email);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (name) user.name = sanitizeHTML(name);
        if (bio !== undefined) user.bio = sanitizeHTML(bio);
        if (avatar !== undefined) user.avatar = avatar; // Base64
        if (theme) user.theme = theme;

        res.json({ success: true, user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка профиля' });
    }
});

app.get('/api/users/search', (req, res) => {
    try {
        const q = req.query.q?.replace('@', '').toLowerCase();
        if (!q) return res.json([]);
        const results = Object.values(db.users)
            .filter(u => u.username.includes(q) || u.name.toLowerCase().includes(q))
            .slice(0, 20)
            .map(u => ({ email: u.email, name: u.name, username: u.username, avatar: u.avatar, isOnline: u.isOnline }));
        res.json(results);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка поиска' });
    }
});

// ==========================================
// API: ЧАТЫ
// ==========================================
app.get('/api/chats/:email', (req, res) => {
    try {
        const email = req.params.email;
        const myChats = Object.values(db.chats).filter(c => c.members.includes(email));
        
        const formatted = myChats.map(c => {
            const msgs = db.messages[c.id] || [];
            const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
            
            let chatData = { ...c, lastMessage: lastMsg };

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

        const chatId = [creatorEmail, targetEmail].sort().join('_');
        
        if (!db.chats[chatId]) {
            db.chats[chatId] = { id: chatId, type: 'private', members: [creatorEmail, targetEmail] };
            db.messages[chatId] = [];
            logAction('chat', `Создан чат`, creatorEmail);
        }
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

app.post('/api/chats/create-group', (req, res) => {
    try {
        const { creatorEmail, type, name } = req.body;
        if (!findUser(creatorEmail) || !name) return res.status(400).json({ error: 'Ошибка данных' });

        const chatId = `chat_${uuidv4()}`;
        db.chats[chatId] = { 
            id: chatId, type: type || 'group', name: sanitizeHTML(name), 
            members: [creatorEmail], admins: [creatorEmail] 
        };
        db.messages[chatId] = [];
        
        res.json({ success: true, chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});