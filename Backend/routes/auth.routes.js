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

    // ADMIN LOGIN (Warden, Guard, or Management)
    if (role === "admin") {
      // Check if it's a warden
      const [wardenRows] = await pool.query(
        "SELECT Wid, Wname FROM warden WHERE Wemail=? AND Wid=?",
        [username, password],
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

      // Check if it's management (Campus/Facilities Incharge)
      const [mgmtRows] = await pool.query(
        "SELECT mid, mrole FROM management WHERE mrole=? AND mid=?",
        [username, password],
      );

      if (mgmtRows.length > 0) {
        const token = jwt.sign(
          { role: "management", mid: mgmtRows[0].mid },
          process.env.JWT_SECRET,
          { expiresIn: "2h" },
        );

        return res.json({
          token,
          role: "admin",
          actualRole: "management",
          name: mgmtRows[0].mrole,
          mid: mgmtRows[0].mid,
          id: mgmtRows[0].mid,
        });
      }

      return res.status(401).json({ msg: "Invalid admin credentials" });
    }

    res.status(400).json({ msg: "Invalid role" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// MANAGEMENT LOGIN endpoint
router.post("/login/management", async (req, res) => {
  const { mid, mcontact } = req.body;

  try {
    const [rows] = await pool.query(
      "SELECT mid, mrole FROM management WHERE mid=? AND mcontact=?",
      [mid, mcontact],
    );

    if (rows.length === 0) {
      return res.status(401).json({ msg: "Invalid credentials" });
    }

    const token = jwt.sign(
      { role: "management", mid: rows[0].mid },
      process.env.JWT_SECRET,
      { expiresIn: "2h" },
    );

    return res.json({
      token,
      role: "management",
      actualRole: "management",
      name: rows[0].mrole,
      mid: rows[0].mid,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
