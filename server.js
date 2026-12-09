const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require("socket.io");
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

const PORT = process.env.PORT || 3000;

// Настройка Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' })); // Увеличенный лимит для картинок
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname)));

// ==========================================
// БАЗА ДАННЫХ В ПАМЯТИ (In-Memory DB)
// ==========================================
const db = {
    users: {},   // email -> user object
    chats: {},   // chatId -> chat object
    logs: [],    // Логи для админки
    sessions: {},// Токены сессий
    stars: 0     // Глобальный счетчик звезд
};

const ADMIN_TOKEN = "SuperSecretMolotKey123";

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ (УТИЛИТЫ)
// ==========================================
const generateId = (length = 9) => {
    return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length);
};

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
    const logEntry = {
        id: generateId(),
        type: type, // 'register', 'login', 'message', 'admin', 'error'
        message: message,
        email: email,
        timestamp: getTimestamp()
    };
    db.logs.push(logEntry);
    // Ограничиваем лог до 500 записей, чтобы сервер не упал
    if (db.logs.length > 500) {
        db.logs.shift();
    }
    console.log(`[LOG] [${type.toUpperCase()}] ${email}: ${message}`);
};

const findUserByUsername = (username) => {
    const clean = username.replace('@', '').toLowerCase();
    return Object.values(db.users).find(u => u.username === clean);
};

const findUserByEmail = (email) => {
    return db.users[email];
};

// ==========================================
// СИГНАЛЬНЫЙ СЕРВЕР ДЛЯ ЗВОНКОВ (WebRTC)
// ==========================================
io.on("connection", (socket) => {
    console.log(`[SOCKET] Новое подключение: ${socket.id}`);

    // Подключение пользователя к своей "комнате" по email
    socket.on("join", (email) => {
        socket.join(email);
        console.log(`[SOCKET] Юзер ${email} зашел в комнату`);
    });

    // Инициализация звонка (отправка оффера)
    socket.on("callUser", (data) => {
        console.log(`[CALL] Звонок от ${data.from} к ${data.userToCall}`);
        io.to(data.userToCall).emit("callUser", { 
            signal: data.signalData, 
            from: data.from, 
            name: data.name 
        });
    });

    // Принятие звонка (отправка ответа)
    socket.on("answerCall", (data) => {
        console.log(`[CALL] Ответ на звонок для ${data.to}`);
        io.to(data.to).emit("callAccepted", data.signal);
    });

    // Завершение звонка
    socket.on("endCall", (data) => {
        io.to(data.to).emit("callEnded");
    });

    socket.on("disconnect", () => {
        console.log(`[SOCKET] Отключился: ${socket.id}`);
    });
});

// ==========================================
// API: АВТОРИЗАЦИЯ И РЕГИСТРАЦИЯ
// ==========================================

// Проверка доступности юзернейма
app.get('/api/auth/check-username/:username', (req, res) => {
    try {
        const cleanUsername = req.params.username.replace('@', '').toLowerCase();
        
        if (cleanUsername.length < 5) {
            return res.json({ available: false, error: 'Минимум 5 символов' });
        }

        const isTaken = findUserByUsername(cleanUsername);
        
        if (isTaken) {
            return res.json({ available: false, error: 'Уже занят' });
        } else {
            return res.json({ available: true, error: null });
        }
    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера при проверке' });
    }
});

// Регистрация
app.post('/api/auth/register', (req, res) => {
    try {
        const { email, password, name, username } = req.body;

        // Валидация
        if (!email || !password || !name || !username) {
            return res.status(400).json({ error: 'Все поля обязательны' });
        }

        if (!email.includes('@') || !email.includes('.')) {
            return res.status(400).json({ error: 'Неверный формат почты' });
        }

        if (password.length < 6) {
            return res.status(400).json({ error: 'Пароль должен быть от 6 символов' });
        }

        if (findUserByEmail(email)) {
            return res.status(400).json({ error: 'Пользователь с такой почтой уже существует' });
        }

        const cleanUn = username.replace('@', '').toLowerCase();
        
        if (cleanUn.length < 5) {
            return res.status(400).json({ error: 'Юзернейм должен быть не менее 5 символов' });
        }

        if (findUserByUsername(cleanUn)) {
            return res.status(400).json({ error: 'Этот юзернейм уже занят' });
        }

        // Создание пользователя
        db.users[email] = {
            email: email,
            password: password, // В реальном проекте: bcrypt.hashSync(password)
            name: sanitizeHTML(name),
            username: cleanUn,
            bio: 'В сети MolotGram',
            avatar: null,
            stars: 100, // Бонус при регистрации
            lastSeen: getTimestamp(),
            createdAt: getTimestamp(),
            theme: 'dark',
            settings: {
                notifications: true,
                sounds: true
            }
        };

        // Автоматически создаем чат "Избранное"
        const savedChatId = `saved_${email}`;
        db.chats[savedChatId] = {
            id: savedChatId,
            type: 'saved',
            name: 'Избранное',
            members: [email],
            messages: [],
            createdAt: getTimestamp()
        };

        logAction('register', `Новый юзер: ${name} (@${cleanUn})`, email);
        
        res.status(201).json({ success: true, message: 'Аккаунт успешно создан' });

    } catch (e) {
        console.error(e);
        res.status(500).json({ error: 'Внутренняя ошибка сервера' });
    }
});

// Вход
app.post('/api/auth/login', (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Введите почту и пароль' });
        }

        const user = findUserByEmail(email);

        if (!user) {
            return res.status(401).json({ error: 'Пользователь не найден' });
        }

        if (user.password !== password) {
            logAction('error', `Неудачная попытка входа`, email);
            return res.status(401).json({ error: 'Неверный пароль' });
        }

        // Обновляем время последнего визита
        user.lastSeen = getTimestamp();
        
        logAction('login', `Успешный вход`, email);
        
        res.json({ success: true, user: user });

    } catch (e) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

// ==========================================
// API: ПРОФИЛЬ И ПОИСК
// ==========================================

// Обновление профиля
app.post('/api/profile/update', (req, res) => {
    try {
        const { email, name, bio, avatar, theme } = req.body;
        
        const user = findUserByEmail(email);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        if (name && name.trim() !== '') user.name = sanitizeHTML(name);
        if (bio !== undefined) user.bio = sanitizeHTML(bio);
        if (avatar !== undefined) user.avatar = avatar; // Base64 картинка
        if (theme) user.theme = theme;

        logAction('profile', `Обновил данные профиля`, email);
        
        res.json({ success: true, user: user });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка обновления' });
    }
});

// Глобальный поиск пользователей
app.get('/api/users/search', (req, res) => {
    try {
        const query = req.query.q;
        if (!query || query.length < 2) {
            return res.json([]);
        }

        const cleanQuery = query.replace('@', '').toLowerCase();
        
        const results = Object.values(db.users)
            .filter(u => 
                u.username.includes(cleanQuery) || 
                u.name.toLowerCase().includes(cleanQuery)
            )
            .slice(0, 20) // Максимум 20 результатов
            .map(u => ({
                email: u.email,
                name: u.name,
                username: u.username,
                avatar: u.avatar,
                lastSeen: u.lastSeen
            }));

        res.json(results);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка поиска' });
    }
});

// ==========================================
// API: ЧАТЫ
// ==========================================

// Получить список чатов пользователя
app.get('/api/chats/:email', (req, res) => {
    try {
        const email = req.params.email;
        
        if (!db.users[email]) return res.status(404).json({ error: 'Юзер не найден' });

        const userChats = Object.values(db.chats).filter(c => c.members.includes(email));
        
        const formatted = userChats.map(c => {
            const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1] : null;
            
            if (c.type === 'private') {
                const partnerEmail = c.members.find(m => m !== email);
                const partner = db.users[partnerEmail];
                
                return {
                    ...c,
                    name: partner ? partner.name : 'Удаленный аккаунт',
                    avatar: partner ? partner.avatar : null,
                    isOnline: partner ? (getTimestamp() - partner.lastSeen < 60000) : false,
                    lastMessage: lastMsg
                };
            }
            return { ...c, lastMessage: lastMsg };
        });

        // Сортировка по времени последнего сообщения
        formatted.sort((a, b) => {
            const timeA = a.lastMessage ? a.lastMessage.timestamp : 0;
            const timeB = b.lastMessage ? b.lastMessage.timestamp : 0;
            return timeB - timeA;
        });

        res.json(formatted);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки чатов' });
    }
});

// Создать личный чат
app.post('/api/chats/create-private', (req, res) => {
    try {
        const { creatorEmail, targetEmail } = req.body;
        
        if (!db.users[creatorEmail] || !db.users[targetEmail]) {
            return res.status(404).json({ error: 'Юзер не найден' });
        }

        // Уникальный ID для личного чата (сортируем email'ы)
        const chatId = [creatorEmail, targetEmail].sort().join('_');
        
        if (!db.chats[chatId]) {
            db.chats[chatId] = {
                id: chatId,
                type: 'private',
                members: [creatorEmail, targetEmail],
                messages: [],
                createdAt: getTimestamp()
            };
            logAction('chat', `Создан личный чат`, creatorEmail);
        }
        
        res.json({ success: true, chatId: chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// Создать группу или канал
app.post('/api/chats/create-group', (req, res) => {
    try {
        const { creatorEmail, type, name } = req.body;
        
        if (!db.users[creatorEmail]) return res.status(404).json({ error: 'Юзер не найден' });
        if (!name) return res.status(400).json({ error: 'Введите название' });

        const chatId = `chat_${generateId()}`;
        
        db.chats[chatId] = {
            id: chatId,
            type: type || 'group',
            name: sanitizeHTML(name),
            members: [creatorEmail],
            admins: [creatorEmail],
            messages: [],
            createdAt: getTimestamp()
        };
        
        logAction('chat', `Создан ${type === 'channel' ? 'канал' : 'группа'}: ${name}`, creatorEmail);
        res.json({ success: true, chatId: chatId });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка' });
    }
});

// ==========================================
// API: СООБЩЕНИЯ
// ==========================================

// Получить сообщения из чата
app.get('/api/messages/:chatId', (req, res) => {
    try {
        const chat = db.chats[req.params.chatId];
        const requester = req.query.email;

        if (!chat) return res.status(404).json({ error: 'Чат не найден' });

        // Отмечаем как прочитанные
        if (requester) {
            chat.messages.forEach(msg => {
                if (msg.senderEmail !== requester) msg.isRead = true;
            });
        }

        res.json(chat);
    } catch (e) {
        res.status(500).json({ error: 'Ошибка загрузки сообщений' });
    }
});

// Отправить сообщение
app.post('/api/messages/send', (req, res) => {
    try {
        const { chatId, senderEmail, text } = req.body;
        
        const chat = db.chats[chatId];
        const user = db.users[senderEmail];

        if (!chat || !user) return res.status(404).json({ error: 'Ошибка данных' });

        // Если это канал, писать могут только админы
        if (chat.type === 'channel' && !chat.admins.includes(senderEmail)) {
            return res.status(403).json({ error: 'В канале могут писать только админы' });
        }

        const newMessage = {
            id: generateId(),
            senderEmail: senderEmail,
            senderName: user.name,
            senderAvatar: user.avatar,
            text: sanitizeHTML(text),
            timestamp: getTimestamp(),
            isRead: false
        };

        chat.messages.push(newMessage);

        // Ограничиваем историю
        if (chat.messages.length > 1000) {
            chat.messages.shift();
        }

        logAction('message', `Написал сообщение`, senderEmail);
        res.status(201).json({ success: true, message: newMessage });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка отправки' });
    }
});

// ==========================================
// API: АДМИНКА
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

        const user = db.users[targetEmail];
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });

        user.stars = (user.stars || 0) + parseInt(amount);
        logAction('admin', `Начислено ${amount} звезд`, targetEmail);
        
        res.json({ success: true, newBalance: user.stars });
    } catch (e) {
        res.status(500).json({ error: 'Ошибка начисления' });
    }
});

// ==========================================
// ЗАПУСК И ОТДАЧА ФАЙЛОВ
// ==========================================

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'admin.html')));
app.get('/client', (req, res) => res.sendFile(path.join(__dirname, 'client.html')));

server.listen(PORT, () => {
    console.log(`[MolotGram] Сервер запущен на порту ${PORT}`);
    console.log(`[MolotGram] Время: ${new Date().toLocaleString()}`);
});