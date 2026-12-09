const express = require('express');
const cors = require('cors');
const path = require('path');
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname)); // Разрешаем серверу отдавать HTML файлы

const users = {}; 
const ADMIN_TOKEN = "SuperSecretMolotKey123"; 

// Регистрация
app.post('/api/register', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: "Введите логин и пароль" });
    if (users[username]) return res.status(400).json({ error: "Этот логин уже занят" });
    users[username] = { password, stars: 0 }; 
    res.json({ success: true, message: "Аккаунт создан!" });
});

// Вход
app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const user = users[username];
    if (!user || user.password !== password) return res.status(401).json({ error: "Неверный логин или пароль" });
    res.json({ success: true, username, stars: user.stars });
});

// Начисление звезд
app.post('/api/admin/give-stars', (req, res) => {
    const { adminToken, targetUser, amount } = req.body;
    if (adminToken !== ADMIN_TOKEN) return res.status(403).json({ error: "Доступ запрещен. Ты не Дуров." });
    const user = users[targetUser];
    if (!user) return res.status(404).json({ error: "Пользователь не найден" });
    user.stars += parseInt(amount);
    res.json({ success: true, message: `Начислено ${amount} звезд пользователю ${targetUser}`, newBalance: user.stars });
});

// Список юзеров для админки
app.get('/api/admin/users/:token', (req, res) => {
    if (req.params.token !== ADMIN_TOKEN) return res.status(403).json({ error: "Отказано" });
    res.json(users);
});

// Открываем Админку по главному адресу
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Сервер запущен на порту ${PORT}`);
});