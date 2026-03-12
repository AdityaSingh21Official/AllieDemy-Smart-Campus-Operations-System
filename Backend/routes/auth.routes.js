const express = require("express");
const jwt = require("jsonwebtoken");
const pool = require("../db");

const router = express.Router();

router.post("/login", async (req, res) => {
  const { role, email, id, username, password } = req.body;

  try {
    // STUDENT LOGIN
    if (role === "student") {
      const [rows] = await pool.query(
        "SELECT sid, Sname FROM student WHERE sid=? AND SoffEmail=?",
        [id, email],
      );
      if (!rows.length) return res.status(401).json({ msg: "Invalid student" });

      const token = jwt.sign(
        { role: "student", sid: rows[0].sid },
        process.env.JWT_SECRET,
        { expiresIn: "2h" },
      );

      return res.json({
        token,
        role: "student",
        actualRole: "student",
        name: rows[0].Sname,
        sid: rows[0].sid,
      });
    }

    // ADMIN LOGIN (Warden or Guard)
    if (role === "admin") {
      // Check if it's a warden
      const [wardenRows] = await pool.query(
        "SELECT Wid, Wname FROM warden WHERE Wemail=? AND Wid=?",
        [username, password], // Using email as username, Wid as password
      );

      if (wardenRows.length > 0) {
        const token = jwt.sign(
          { role: "warden", wid: wardenRows[0].Wid },
          process.env.JWT_SECRET,
          { expiresIn: "2h" },
        );

        return res.json({
          token,
          role: "admin",
          actualRole: "warden",
          name: wardenRows[0].Wname,
          wid: wardenRows[0].Wid,
          id: wardenRows[0].Wid,
        });
      }

      // Check if it's a guard
      const [guardRows] = await pool.query(
        "SELECT Gid, Gname FROM guard WHERE Gusername=? AND Gpassword=?",
        [username, password],
      );

      if (guardRows.length > 0) {
        const token = jwt.sign(
          { role: "guard", gid: guardRows[0].Gid },
          process.env.JWT_SECRET,
          { expiresIn: "2h" },
        );

        return res.json({
          token,
          role: "admin",
          actualRole: "guard",
          name: guardRows[0].Gname,
          gid: guardRows[0].Gid,
          id: guardRows[0].Gid,
        });
      }

      return res.status(401).json({ msg: "Invalid admin credentials" });
    }

    res.status(400).json({ msg: "Invalid role" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
