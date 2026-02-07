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
