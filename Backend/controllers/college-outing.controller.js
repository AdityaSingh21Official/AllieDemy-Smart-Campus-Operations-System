const pool = require("../db");
const jwt = require("jsonwebtoken");

// Helper to verify guard/warden access
function verifyGuardOrWarden(req, res) {
  const token = req.headers.authorization;
  if (!token) {
    res.status(401).json({ msg: "No token" });
    return null;
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== "guard" && decoded.role !== "warden") {
      res.status(403).json({ msg: "Access denied" });
      return null;
    }
    return decoded;
  } catch {
    res.status(401).json({ msg: "Invalid token" });
    return null;
  }
}

/**
 * Get all approved college outings for today
 */
exports.getTodaysApprovedCollegeOutings = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;

  try {
    const [rows] = await pool.query(`
      SELECT 
        o.Oid,
        o.sid,
        s.Sname,
        s.profile_image,
        co.boarding_status,
        co.return_status
      FROM outing o
      JOIN student s ON o.sid = s.sid
      JOIN college_outing co ON o.Oid = co.oid
      WHERE o.OutingCategory = 'college'
        AND o.status = 'APPROVED'
        AND o.outingDate = CURDATE()
      ORDER BY s.Sname ASC
    `);

    res.json(rows);
  } catch (err) {
    console.error("getTodaysApprovedCollegeOutings error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Mark student as boarded (going out)
 */
exports.markBoardingAttendance = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;

  const { oid } = req.body;

  try {
    await pool.query(
      `UPDATE college_outing 
       SET boarding_status = 'boarded'
       WHERE oid = ?`,
      [oid],
    );

    res.json({ msg: "Student marked as boarded" });
  } catch (err) {
    console.error("markBoardingAttendance error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Complete boarding session - mark absent students as "Unutilized"
 */
exports.completeBoardingSession = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;

  try {
    // Mark all pending boarding students as absent
    await pool.query(`
      UPDATE college_outing co
      JOIN outing o ON co.oid = o.Oid
      SET co.boarding_status = 'absent', co.return_status = 'N.A'
      WHERE o.OutingCategory = 'college'
        AND o.status = 'APPROVED'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'pending'
    `);

    // Mark those students' outing status as "unutilized"
    await pool.query(`
      UPDATE outing o
      JOIN college_outing co ON o.Oid = co.oid
      SET o.status = 'unutilized'
      WHERE o.OutingCategory = 'college'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'absent'
    `);

    res.json({ msg: "Boarding session completed" });
  } catch (err) {
    console.error("completeBoardingSession error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Mark student as returned (coming back)
 */
exports.markReturnAttendance = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;

  const { oid } = req.body;

  try {
    // Check if student actually boarded
    const [rows] = await pool.query(
      `SELECT boarding_status FROM college_outing WHERE oid = ?`,
      [oid],
    );

    if (rows.length === 0 || rows[0].boarding_status !== "boarded") {
      return res.status(400).json({ msg: "Student did not board the bus" });
    }

    await pool.query(
      `UPDATE college_outing 
       SET return_status = 'returned'
       WHERE oid = ?`,
      [oid],
    );

    res.json({ msg: "Student marked as returned" });
  } catch (err) {
    console.error("markReturnAttendance error:", err);
    res.status(500).json({ error: err.message });
  }
};

/**
 * Complete return session
 */
exports.completeReturnSession = async (req, res) => {
  const user = verifyGuardOrWarden(req, res);
  if (!user) return;

  try {
    // Mark students who boarded but didn't return as absent on return
    await pool.query(`
      UPDATE college_outing co
      JOIN outing o ON co.oid = o.Oid
      SET co.return_status = 'absent'
      WHERE o.OutingCategory = 'college'
        AND o.status = 'APPROVED'
        AND o.outingDate = CURDATE()
        AND co.boarding_status = 'boarded'
        AND co.return_status = 'pending'
    `);

    res.json({ msg: "Return session completed" });
  } catch (err) {
    console.error("completeReturnSession error:", err);
    res.status(500).json({ error: err.message });
  }
};
