const multer = require("multer");
const path = require("path");

const storage = multer.diskStorage({
  destination: "uploads/profile_pics",
  filename: (req, file, cb) => {
    cb(null, `student_${req.user.sid}${path.extname(file.originalname)}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
});

module.exports = upload;
