import { type Request } from 'express';
import multer from 'multer';

import { HttpError } from '../errors/http-error.js';

const expectedUploadFields: multer.Field[] = [
  {
    name: 'holdings',
    maxCount: 1,
  },
  {
    name: 'activities',
    maxCount: 1,
  },
];

const storage = multer.memoryStorage();

function fileFilter(_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) {
  if (file.mimetype !== 'text/csv') {
    return cb(
      new HttpError(
        `Upload rejected: unsupported MIME type "${file.mimetype}"`,
        'Please upload a CSV file',
        415,
      ),
    );
  }
  return cb(null, true);
}

export function csvUpload() {
  const maxSizeFiveMiB = 5 << 20;
  const upload = multer({
    limits: { fileSize: maxSizeFiveMiB },
    storage: storage,
    fileFilter: fileFilter,
  });

  return upload.fields(expectedUploadFields);
}
