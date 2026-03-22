const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");

// Management dashboard
router.get("/dashboard", auth("management"), (req, res) => {
  res.sendFile("management-dashboard.html", { root: "./public" });
});

// Complaint handling page
router.get("/handling", auth("management"), (req, res) => {
  res.sendFile("complaint-handling.html", { root: "./public" });
});

module.exports = router;
