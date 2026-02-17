const pool = require("../db");

exports.uploadProfilePic = async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT profile_image FROM student WHERE sid=?",
      [req.user.sid],
    );

    if (rows[0].profile_image)
      return res.status(403).json({ msg: "Photo already uploaded" });

    await pool.query("UPDATE student SET profile_image=? WHERE sid=?", [
      req.file.path,
      req.user.sid,
    ]);

    res.json({ msg: "Profile photo uploaded successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Get student profile (name)
exports.getProfile = async (req, res) => {
  try {
    const [rows] = await pool.query(
      "SELECT sid, Sname FROM student WHERE sid = ?",
      [req.user.sid],
    );
    if (!rows.length) return res.status(404).json({ msg: "Student not found" });
    res.json({ sid: rows[0].sid, name: rows[0].Sname });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// Get student's full outing history (all statuses)
exports.getMyOutingHistory = async (req, res) => {
  const sid = req.user.sid;
  try {
    const [rows] = await pool.query(
      `SELECT 
         o.Oid, o.destination, o.OutingCategory, o.OutingTime,
         o.outingDate, o.status,
         so.exit_time, so.entry_time
       FROM outing o
       LEFT JOIN self_outing so ON so.oid = o.Oid
       WHERE o.sid = ?
       ORDER BY o.outingDate DESC, o.Oid DESC`,
      [sid],
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
