require("dotenv").config();
const pool = require("./db");
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());
app.use("/uploads", express.static("uploads"));

app.use("/api/auth", require("./routes/auth.routes"));
app.use("/api/student", require("./routes/student.routes"));
app.use("/api/warden", require("./routes/warden.routes"));
app.use("/api/outing", require("./routes/outing.routes"));
app.use("/api/qr", require("./routes/qr.routes"));

const cron = require("node-cron");

// Auto-reject expired pending outings every day at 11:59 PM
cron.schedule("59 23 * * *", async () => {
  try {
    await pool.query(
      `UPDATE outing
       SET status = 'rejected'
       WHERE status = 'pending'
         AND outingDate < CURDATE()`,
    );
    console.log("✅ Auto-rejected expired pending outings");
  } catch (err) {
    console.error("❌ Error auto-rejecting outings:", err);
  }
});

app.get("/", (req, res) => {
  res.send("Backend is running");
});

app.listen(process.env.PORT, () => {
  console.log(`Backend running on http://localhost:${process.env.PORT}`);
});
