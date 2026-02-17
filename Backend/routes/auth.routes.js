const express = require("express");
const jwt = require("jsonwebtoken");
const pool = require("../db");

const router = express.Router();

router.post("/login", async (req, res) => {
  const { role, email, id } = req.body;

  try {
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
      // return res.json({ token, role: "student" });
      return res.json({
        token,
        role: "student",
        name: rows[0].Sname,
        sid: rows[0].sid,
      });
    }

    if (role === "warden") {
      const [rows] = await pool.query(
        "SELECT Wid, Wname FROM warden WHERE Wid=? AND Wemail=?",
        [id, email],
      );
      if (!rows.length) return res.status(401).json({ msg: "Invalid warden" });

      const token = jwt.sign(
        { role: "warden", wid: rows[0].Wid },
        process.env.JWT_SECRET,
        { expiresIn: "2h" },
      );
      // return res.json({ token, role: "warden" });
      return res.json({
        token,
        role: "warden",
        name: rows[0].Wname,
        wid: rows[0].Wid,
      });
    }

    res.status(400).json({ msg: "Invalid role" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
