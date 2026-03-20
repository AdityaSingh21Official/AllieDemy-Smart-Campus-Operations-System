const jwt = require("jsonwebtoken");
const QRCode = require("qrcode");
const pool = require("../db");

/**
 * Generate QR after approval (student side - self category for OUT/IN, college category for IN only)
 */
exports.generateQR = async (req, res) => {
  const sid = req.user.sid;
  const { oid, direction } = req.body; // direction: OUT or IN

  try {
    // check approved outing (self for both OUT/IN, college for IN only)
    const [rows] = await pool.query(
      `SELECT so.approval_status, co.boarding_status, o.OutingCategory
       FROM outing o
       LEFT JOIN self_outing so ON so.oid = o.Oid
       LEFT JOIN college_outing co ON co.oid = o.Oid
       WHERE o.Oid=? AND o.sid=?`,
      [oid, sid],
    );

    if (rows.length === 0) {
      return res.status(403).json({ msg: "Outing not found" });
    }

    const category = rows[0].OutingCategory.toLowerCase();

    // Validate based on category and direction
    if (category === "self") {
      if (rows[0].approval_status !== "approved") {
        return res.status(403).json({ msg: "Outing not approved" });
      }
    } else if (category === "college") {
      if (direction !== "IN") {
        return res
          .status(403)
          .json({ msg: "College outing uses OTP for boarding, not QR" });
      }
      if (rows[0].boarding_status !== "boarded") {
        return res.status(403).json({ msg: "You must be boarded first" });
      }
      // Allow QR generation even if marked as 'late' - they still need to scan to record entry time
      if (rows[0].return_status === "returned") {
        return res.status(403).json({ msg: "Already returned" });
      }
    } else {
      return res.status(403).json({ msg: "Invalid outing category" });
    }

    // create short-lived token (5 min)
    const token = jwt.sign({ oid, sid, direction }, process.env.JWT_SECRET, {
      expiresIn: "5m",
    });

    const qr = await QRCode.toDataURL(token);

    res.json({ qr });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * Guard scans QR - VALIDATE ONLY, don't update DB yet
 */
exports.verifyQR = async (req, res) => {
  const { token } = req.body;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { oid, sid, direction } = decoded;

    const [rows] = await pool.query(
      `SELECT 
        s.sid, s.Sname, s.profile_image,
        o.OutingCategory,
        so.exit_time, so.entry_time,
        co.boarding_status, co.return_status
       FROM student s
       JOIN outing o ON s.sid = o.sid
       LEFT JOIN self_outing so ON so.oid = o.Oid
       LEFT JOIN college_outing co ON co.oid = o.Oid
       WHERE o.Oid=?`,
      [oid],
    );

    if (rows.length === 0)
      return res.status(404).json({ msg: "Invalid outing" });

    const category = rows[0].OutingCategory.toLowerCase();

    // Check validity but DON'T update yet
    if (direction === "OUT") {
      if (category === "self") {
        if (rows[0].exit_time)
          return res.status(400).json({ msg: "Already exited" });
      } else {
        return res
          .status(400)
          .json({ msg: "College outing uses OTP for boarding" });
      }
    }

    if (direction === "IN") {
      if (category === "self") {
        if (!rows[0].exit_time)
          return res.status(400).json({ msg: "Exit not recorded yet" });
        if (rows[0].entry_time)
          return res.status(400).json({ msg: "Already returned" });
      }
    } else if (category === "college") {
      if (rows[0].boarding_status !== "boarded")
        return res.status(400).json({ msg: "Not marked as boarded" });
      // Allow scanning even if marked as 'late' - need to record entry time
      if (rows[0].return_status === "returned")
        return res.status(400).json({ msg: "Already returned" });
    }

    // Return student info + token for confirmation
    res.json({
      msg: `Valid QR (${direction})`,
      student: rows[0],
      direction: direction,
      token: token, // Send back for confirmation
    });
  } catch (err) {
    console.error("QR Verify Error:", err.message);
    res.status(401).json({ msg: "QR expired or invalid" });
  }
};

/**
 * Guard confirms scan - NOW update the database
 */
exports.confirmScan = async (req, res) => {
  const { token } = req.body;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const { oid, direction } = decoded;

    const [rows] = await pool.query(
      `SELECT so.exit_time, so.entry_time, so.status as self_status, 
              o.sid, o.OutingCategory,
              co.boarding_status, co.return_status
       FROM outing o
       LEFT JOIN self_outing so ON o.Oid = so.oid
       LEFT JOIN college_outing co ON o.Oid = co.oid
       WHERE o.Oid = ?`,
      [oid],
    );

    if (rows.length === 0)
      return res.status(404).json({ msg: "Invalid outing" });

    const sid = rows[0].sid;
    const category = rows[0].OutingCategory.toLowerCase();

    // Check if current time is after 10 PM
    const now = new Date();
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:00`;
    const isAfter10PM = currentTime > "22:00:00";

    // Update database
    if (direction === "OUT") {
      if (category !== "self") {
        return res.status(400).json({ msg: "Invalid operation" });
      }
      if (rows[0].exit_time)
        return res.status(400).json({ msg: "Already exited" });

      await pool.query(
        `UPDATE self_outing SET exit_time=NOW(), status='exited' WHERE oid=?`,
        [oid],
      );

      // Notify student via socket that they've been marked as EXITED
      const io = req.app.get("io");
      const userSockets = req.app.get("userSockets");
      const socketId = userSockets.get(`student_${sid}`);

      if (socketId) {
        io.to(socketId).emit("exit-confirmed");
      }
    }

    if (direction === "IN") {
      if (category === "self") {
        if (!rows[0].exit_time)
          return res.status(400).json({ msg: "Exit not recorded" });
        if (rows[0].entry_time)
          return res.status(400).json({ msg: "Already returned" });

        // Determine status based on time and current status
        let newStatus = "returned";
        if (rows[0].self_status === "late") {
          // Was already marked late, keep as late but record entry time
          newStatus = "late";
        } else if (isAfter10PM) {
          // Returning after 10 PM for the first time
          newStatus = "late";
        }

        await pool.query(
          `UPDATE self_outing SET entry_time=NOW(), status=? WHERE oid=?`,
          [newStatus, oid],
        );

        // Notify student via socket
        const io = req.app.get("io");
        const userSockets = req.app.get("userSockets");
        const socketId = userSockets.get(`student_${sid}`);

        if (socketId) {
          if (newStatus === "late") {
            io.to(socketId).emit("entry-confirmed-late");
          } else {
            io.to(socketId).emit("entry-confirmed");
          }
        }

        if (newStatus === "late") {
          return res.json({
            msg: "Late entry confirmed (after 10 PM)",
            direction: direction,
            late: true,
          });
        }
      } else if (category === "college") {
        if (rows[0].boarding_status !== "boarded")
          return res.status(400).json({ msg: "Not marked as boarded" });
        // Check entry_time instead of status - late students haven't actually scanned yet
        if (rows[0].entry_time)
          return res.status(400).json({ msg: "Already returned" });

        // Determine status based on current return_status
        let newStatus = "returned";
        if (rows[0].return_status === "late") {
          // Was already marked late by cron
          newStatus = "late";
        } else if (isAfter10PM) {
          // Returning after 10 PM for the first time
          newStatus = "late";
        }

        await pool.query(
          `UPDATE college_outing 
           SET return_status=?, entry_time=NOW() 
           WHERE oid=?`,
          [newStatus, oid],
        );

        // Notify student via socket
        const io = req.app.get("io");
        const userSockets = req.app.get("userSockets");
        const socketId = userSockets.get(`student_${sid}`);

        if (socketId) {
          if (newStatus === "late") {
            io.to(socketId).emit("college-return-confirmed-late");
          } else {
            io.to(socketId).emit("college-return-confirmed");
          }
        }

        if (newStatus === "late") {
          return res.json({
            msg: "Late return confirmed (after 10 PM)",
            direction: direction,
            late: true,
          });
        }
      }
    }

    res.json({
      msg: `${direction === "OUT" ? "Exit" : "Entry"} confirmed successfully`,
      direction: direction,
    });
  } catch (err) {
    console.error("Confirm Error:", err.message);
    res.status(401).json({ msg: "Confirmation failed" });
  }
};
