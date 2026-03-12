const express = require("express");
const router = express.Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/qr.controller");

router.post("/generate", auth("student"), controller.generateQR);
router.post("/verify", controller.verifyQR); // guard scan
router.post("/confirm", controller.confirmScan); // NEW - actually update DB

module.exports = router;
