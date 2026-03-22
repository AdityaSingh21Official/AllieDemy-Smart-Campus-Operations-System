const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");

// Event creation page
router.get("/create", auth("management"), (req, res) => {
  res.sendFile("create-event.html", { root: "./public" });
});

// Event votes page
router.get("/votes", auth("management"), (req, res) => {
  res.sendFile("event-votes.html", { root: "./public" });
});

module.exports = router;
