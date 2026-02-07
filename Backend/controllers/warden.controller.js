const pool = require("../db");

/**
 * Get all pending outing requests
 */
exports.getPendingOutings = async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT 
        o.Oid,
        o.destination,
        o.OutingTime,
        o.OutingCategory,
        o.outingDate,
        s.sid,
        s.Sname,
        s.SoffEmail
      FROM outing o
      JOIN student s ON o.sid = s.sid
      WHERE o.Oid NOT IN (SELECT oid FROM self_outing)
    `);

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Approve or reject outing
 * decision = 'approved' | 'rejected'
 */
exports.decideOuting = async (req, res) => {
  const { oid, decision } = req.body;
  const wid = req.user.wid;

  try {
    if (!oid || !decision) {
      return res.status(400).json({ msg: "Missing data" });
    }

    if (!["approved", "rejected"].includes(decision.toLowerCase())) {
      return res.status(400).json({ msg: "Invalid decision" });
    }

    // Insert into self_outing for BOTH approved and rejected
    await pool.query(
      `INSERT INTO self_outing (oid, transportType, return_time, approval_status, wid)
       VALUES (?, 'NA', '00:00:00', ?, ?)`,
      [oid, decision.toLowerCase(), wid],
    );

    res.json({ msg: `Outing ${decision}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
