const pool = require("../db");

// ─── Helper Functions ───────────────────────────────────────────────────────

// Extract main keywords from complaint description
function extractKeywords(description) {
  const stopwords = [
    "the",
    "is",
    "at",
    "which",
    "on",
    "a",
    "an",
    "as",
    "are",
    "was",
    "were",
    "been",
    "be",
    "have",
    "has",
    "had",
    "do",
    "does",
    "did",
    "will",
    "would",
    "should",
    "could",
    "may",
    "might",
    "must",
    "can",
    "of",
    "in",
    "to",
    "for",
    "with",
    "by",
    "from",
    "and",
    "or",
    "but",
    "not",
    "this",
    "that",
    "these",
    "those",
    "my",
    "we",
    "us",
    "our",
    "your",
    "their",
    "it",
    "its",
  ];

  const words = description
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !stopwords.includes(word));

  // Count word frequency
  const wordFreq = {};
  words.forEach((word) => {
    wordFreq[word] = (wordFreq[word] || 0) + 1;
  });

  // Get top 5 keywords
  return Object.entries(wordFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word]) => word)
    .join(",");
}

// Calculate similarity between two keyword sets (Jaccard similarity)
function calculateSimilarity(keywords1, keywords2) {
  const set1 = new Set(
    keywords1
      .toLowerCase()
      .split(",")
      .filter((k) => k),
  );
  const set2 = new Set(
    keywords2
      .toLowerCase()
      .split(",")
      .filter((k) => k),
  );

  if (set1.size === 0 || set2.size === 0) return 0;

  const intersection = new Set([...set1].filter((x) => set2.has(x)));
  const union = new Set([...set1, ...set2]);

  return intersection.size / union.size;
}

// Get management ID for category
async function getManagementForCategory(category) {
  const categoryMapping = {
    "Hostel Facilities": "Hostel Manager",
    "Food & Mess": "Mess Manager",
    Maintenance: "Maintenance Head",
    Academic: "Academic Coordinator",
    Transport: "Transport Manager",
  };

  const mrole = categoryMapping[category];

  if (!mrole) {
    // Default to Campus Incharge
    const [[campus]] = await pool.query(
      `SELECT mid FROM management WHERE mrole = 'Campus Incharge' LIMIT 1`,
    );
    return campus ? campus.mid : null;
  }

  const [[mgmt]] = await pool.query(
    `SELECT mid FROM management WHERE mrole = ? LIMIT 1`,
    [mrole],
  );

  return mgmt ? mgmt.mid : null;
}

// ─── Controller Functions ──────────────────────────────────────────────────

// Submit complaint with intelligent grouping
exports.submitComplaint = async (req, res) => {
  const { category, description } = req.body;
  const sid = req.user.sid;

  try {
    if (!category || !description) {
      return res.status(400).json({ msg: "Category and description required" });
    }

    // Extract keywords
    const keywords = extractKeywords(description);
    console.log(`Extracted keywords: ${keywords}`);

    // Find similar complaints in same category (only pending/in-progress)
    const [existingGroups] = await pool.query(
      `SELECT cg.group_id, cg.keywords, cg.complaint_count 
       FROM complaint_group cg
       JOIN complaint c ON c.group_id = cg.group_id
       WHERE cg.category = ?
         AND c.Cstatus IN ('pending', 'in-progress')
       GROUP BY cg.group_id
       ORDER BY cg.created_at DESC`,
      [category],
    );

    let groupId = null;
    const similarityThreshold = 0.5; // 50% similarity

    // Check for similar complaints
    for (const group of existingGroups) {
      const similarity = calculateSimilarity(keywords, group.keywords);
      console.log(`Similarity with group ${group.group_id}: ${similarity}`);

      if (similarity >= similarityThreshold) {
        groupId = group.group_id;

        // Increment complaint count
        await pool.query(
          `UPDATE complaint_group 
           SET complaint_count = complaint_count + 1 
           WHERE group_id = ?`,
          [groupId],
        );
        console.log(`Grouped into existing group ${groupId}`);
        break;
      }
    }

    // If no similar complaint found, create new group
    if (!groupId) {
      const [groupResult] = await pool.query(
        `INSERT INTO complaint_group (category, keywords, complaint_count)
         VALUES (?, ?, 1)`,
        [category, keywords],
      );
      groupId = groupResult.insertId;
      console.log(`Created new group ${groupId}`);
    }

    // Determine management assignment
    const assignedMid = await getManagementForCategory(category);

    // Insert the complaint
    const [result] = await pool.query(
      `INSERT INTO complaint (Cdate, category, Assigned_to_mid, Cstatus, cdesc, sid, group_id)
       VALUES (CURDATE(), ?, ?, 'pending', ?, ?, ?)`,
      [category, assignedMid, description, sid, groupId],
    );

    // Update first_complaint_id if this is the first in group
    await pool.query(
      `UPDATE complaint_group 
       SET first_complaint_id = COALESCE(first_complaint_id, ?)
       WHERE group_id = ?`,
      [result.insertId, groupId],
    );

    res.json({
      msg: "Complaint submitted successfully",
      cid: result.insertId,
      grouped: existingGroups.length > 0 && groupId !== null,
    });
  } catch (err) {
    console.error("submitComplaint error:", err);
    res.status(500).json({ error: err.message });
  }
};

// Get complaints for management with escalation logic
exports.getComplaintsForManagement = async (req, res) => {
  const mid = req.user.mid;

  try {
    // Get management role
    const [[mgmtInfo]] = await pool.query(
      `SELECT mrole FROM management WHERE mid = ?`,
      [mid],
    );

    if (!mgmtInfo) {
      return res.status(404).json({ msg: "Management not found" });
    }

    const role = mgmtInfo.mrole;

    // Build query based on role and escalation logic
    let query = `
      SELECT 
        cg.group_id,
        cg.category,
        cg.keywords,
        cg.complaint_count,
        c.Cid as first_cid,
        c.cdesc as first_description,
        c.Cdate,
        c.Cstatus,
        c.Resolution_Date,
        c.Assigned_to_mid,
        s.Sname as first_student_name,
        s.sid as first_student_id,
        m.mrole as assigned_to
      FROM complaint_group cg
      JOIN complaint c ON c.Cid = cg.first_complaint_id
      JOIN student s ON c.sid = s.sid
      LEFT JOIN management m ON c.Assigned_to_mid = m.mid
      WHERE 1=1
    `;

    const params = [];

    if (role === "Registrar") {
      // Registrar sees complaints with count >= 10
      query += ` AND cg.complaint_count >= 10`;
    } else if (role === "Campus Incharge") {
      // Campus Incharge sees complaints with count >= 5
      query += ` AND cg.complaint_count >= 5`;
    } else {
      // Specific department heads see their assigned complaints (all counts)
      query += ` AND c.Assigned_to_mid = ?`;
      params.push(mid);
    }

    query += ` ORDER BY cg.complaint_count DESC, c.Cdate DESC`;

    const [complaints] = await pool.query(query, params);

    res.json(complaints);
  } catch (err) {
    console.error("getComplaintsForManagement error:", err);
    res.status(500).json({ error: err.message });
  }
};

// Get all students who filed complaints in a group
exports.getComplaintGroupDetails = async (req, res) => {
  const { groupId } = req.params;

  try {
    const [students] = await pool.query(
      `SELECT 
        c.Cid,
        c.cdesc,
        c.Cdate,
        s.sid,
        s.Sname,
        s.SoffEmail
      FROM complaint c
      JOIN student s ON c.sid = s.sid
      WHERE c.group_id = ?
      ORDER BY c.Cdate DESC`,
      [groupId],
    );

    res.json(students);
  } catch (err) {
    console.error("getComplaintGroupDetails error:", err);
    res.status(500).json({ error: err.message });
  }
};

// Update complaint status
exports.updateComplaintStatus = async (req, res) => {
  const { groupId, status } = req.body;
  const mid = req.user.mid;

  try {
    // Get group info
    const [[group]] = await pool.query(
      `SELECT cg.group_id, c.Assigned_to_mid
       FROM complaint_group cg
       JOIN complaint c ON c.group_id = cg.group_id
       WHERE cg.group_id = ?
       LIMIT 1`,
      [groupId],
    );

    if (!group) {
      return res.status(404).json({ msg: "Complaint group not found" });
    }

    // Check authorization
    const [[mgmt]] = await pool.query(
      `SELECT mrole FROM management WHERE mid = ?`,
      [mid],
    );

    const canUpdate =
      group.Assigned_to_mid === mid ||
      mgmt.mrole === "Campus Incharge" ||
      mgmt.mrole === "Registrar";

    if (!canUpdate) {
      return res
        .status(403)
        .json({ msg: "Not authorized to update this complaint" });
    }

    // Update all complaints in the group
    if (status === "resolved") {
      await pool.query(
        `UPDATE complaint 
         SET Cstatus = 'resolved', Resolution_Date = CURDATE()
         WHERE group_id = ?`,
        [groupId],
      );
    } else {
      await pool.query(
        `UPDATE complaint 
         SET Cstatus = ?
         WHERE group_id = ?`,
        [status, groupId],
      );
    }

    res.json({ msg: "Complaint status updated successfully" });
  } catch (err) {
    console.error("updateComplaintStatus error:", err);
    res.status(500).json({ error: err.message });
  }
};

// Get student's own complaints
exports.getMyComplaints = async (req, res) => {
  const sid = req.user.sid;

  try {
    const [complaints] = await pool.query(
      `SELECT 
        c.Cid,
        c.Cdate,
        c.category,
        c.cdesc,
        c.Cstatus,
        c.Resolution_Date,
        m.mrole as assigned_to
      FROM complaint c
      LEFT JOIN management m ON c.Assigned_to_mid = m.mid
      WHERE c.sid = ?
      ORDER BY c.Cdate DESC`,
      [sid],
    );

    res.json(complaints);
  } catch (err) {
    console.error("getMyComplaints error:", err);
    res.status(500).json({ error: err.message });
  }
};
