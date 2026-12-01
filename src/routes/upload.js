const path = require('node:path');
const express = require('express');
const multer = require('multer');
const { AppError } = require('../errors');
const { readUserName } = require('../middleware/validators');

const MAX_FILE_SIZE_MB = 2;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_MB * 1024 * 1024, files: 1 },
  fileFilter(req, file, cb) {
    // Browsers report different MIME types for CSV (text/csv, application/vnd.ms-excel...),
    // so the extension is the reliable check.
    if (path.extname(file.originalname).toLowerCase() !== '.csv') {
      return cb(new AppError(400, 'Only .csv files are allowed'));
    }
    cb(null, true);
  },
});

function createUploadRouter(batchService) {
  const router = express.Router();

  // POST /upload  (multipart/form-data: file=<csv>, uploaded_by=<maker name>)
  router.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'No file uploaded. Send the CSV in a form-data field named "file".');
    }

    const result = batchService.createBatchFromCsv({
      fileName: req.file.originalname,
      content: req.file.buffer.toString('utf8'),
      uploadedBy: readUserName(req.body?.uploaded_by, 'maker', 'uploaded_by'),
    });

    res.status(201).json(result);
  });

  return router;
}

module.exports = { createUploadRouter, MAX_FILE_SIZE_MB };
