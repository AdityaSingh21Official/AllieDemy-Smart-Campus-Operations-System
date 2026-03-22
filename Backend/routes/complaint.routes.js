const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const complaintController = require("../controllers/complaint.controller");

// Student routes
router.post("/submit", auth("student"), complaintController.submitComplaint);
router.get(
  "/my-complaints",
  auth("student"),
  complaintController.getMyComplaints,
);

// Management routes
router.get(
  "/list",
  auth("management"),
  complaintController.getComplaintsForManagement,
);
router.get(
  "/group/:groupId",
  auth("management"),
  complaintController.getComplaintGroupDetails,
);
router.post(
  "/update-status",
  auth("management"),
  complaintController.updateComplaintStatus,
);

// Pages (management only)
router.get("/handling", auth("management"), (req, res) => {
  res.sendFile("complaint-handling.html", { root: "./public" });
});

module.exports = router;
