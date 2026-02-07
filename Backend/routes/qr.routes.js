const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/qr.controller");

router.post("/generate", auth("student"), controller.generateQR);
router.post("/verify", controller.verifyQR); // guard scan

module.exports = router;
