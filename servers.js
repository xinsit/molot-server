const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// Временная база данных (пока в памяти, потом сделаем постоянную)
const users = {}; 
const ADMIN_TOKEN = "SuperSecretMolotKey123"; // ЭТО ТВОЙ КЛЮЧ ДУРОВА

// 1. Регистрация пользователя
app.post('/api/register', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: "Введите логин и пароль" });
    if (users[username]) return res.status(400).json({ error: "Этот логин уже занят" });

    users[username] = { password, stars: 0 }; // При регистрации даем 0 звезд
    res.json({ success: true, message: "Аккаунт создан!" });
});

// 2. Вход в аккаунт
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const user = users[username];
    if (!user || user.password !== password) return res.status(401).json({ error: "Неверный логин или пароль" });
    
    // В реальности тут нужно выдавать токен, но для теста просто пускаем
    res.json({ success: true, username, stars: user.stars });
});

// 3. Получить баланс
app.get('/api/balance/:username', (req, res) => {
    const user = users[req.params.username];
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });
    res.json({ stars: user.stars });
});

// 4. АДМИНКА: Начислить звезды (Только для тебя!)
app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetUser, amount } = req.body;
    
    // Проверяем, что ты - это ты (Дуров)
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: "Доступ запрещен. Ты не Дуров." });

    const user = users[targetUser];
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });

    user.stars += parseInt(amount);
    res.json({ success: true, message: `Начислено ${amount} звезд пользователю ${targetUser}`, newBalance: user.stars });
});

// 5. АДМИНКА: Посмотреть всех юзеров
app.get('/api/admin/users/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: "Отказано" });
    res.json(users);
});

// Запуск сервера
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Сервер запущен на порту ${PORT}`);
});