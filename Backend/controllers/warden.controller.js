const pool = require("../db");

/**
 * Get all pending outing requests
 */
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
      WHERE (o.status = 'pending')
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

    // Check outing category first
    const [outings] = await pool.query(
      `SELECT OutingCategory FROM outing WHERE Oid = ?`,
      [oid],
    );

    if (outings.length === 0) {
      return res.status(404).json({ msg: "Outing not found" });
    }

    const category = outings[0].OutingCategory.toLowerCase();

    // Update the status column in the outing table
    await pool.query(`UPDATE outing SET status = ? WHERE Oid = ?`, [
      decision.toLowerCase(),
      oid,
    ]);

    // Only insert into self_outing if category is 'self'
    if (category === "self") {
      await pool.query(
        `INSERT INTO self_outing (oid, transportType, return_time, approval_status, wid)
         VALUES (?, 'NA', '00:00:00', ?, ?)`,
        [oid, decision.toLowerCase(), wid],
      );
    }
    // TODO: Add handling for other categories (group, etc.) when tables are ready

    res.json({ msg: `Outing ${decision}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
