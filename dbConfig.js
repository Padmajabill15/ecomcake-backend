require('dotenv').config();
const mysql = require('mysql2');

// Support both PlanetScale connection string and traditional config
const createConnection = () => {
  if (process.env.DATABASE_URL) {
    // For PlanetScale (production)
    console.log("🔌 Connecting to PlanetScale...");
    return mysql.createConnection(process.env.DATABASE_URL);
  } else {
    // For local MySQL (development)
    console.log("🔌 Connecting to Local MySQL...");
    return mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || 'root123',
      database: process.env.DB_NAME || 'ecoms',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0
    });
  }
};

const db = createConnection();

db.connect((err) => {
  if (err) {
    console.error("❌ Database connection failed:", err.message);
    // Retry after 3 seconds
    setTimeout(() => {
      console.log("🔄 Retrying database connection...");
      db.connect();
    }, 3000);
  } else {
    console.log("✅ Database connected successfully");
  }
});

module.exports = db;