import express, { type Express, type ErrorRequestHandler } from 'express';
import multer from 'multer';

import { HttpError } from './errors/http-error.js';
import { uploadRouter } from './routes/uploads.js';

export const app: Express = express();

// Serve homepage
app.use(express.static('public'));
app.use('/api', uploadRouter);

const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
  let errorMsg: string = 'Something went wrong. Please try again.';
  // General default error code
  let statusCode: number = 500;

  if (err instanceof HttpError) {
    errorMsg = err.clientMessage;
    statusCode = err.statusCode;
  }

  // MulterError docs and their codes:
  // https://expressjs.com/en/resources/middleware/multer/#error-handling
  // https://github.com/expressjs/multer/blob/main/lib/multer-error.js
  else if (err instanceof multer.MulterError) {
    switch (err.code) {
      case 'LIMIT_FILE_SIZE':
        errorMsg = 'Each file must be smaller than 5 MiB';
        statusCode = 413;
        break;
      case 'LIMIT_UNEXPECTED_FILE':
        statusCode = 400;
        if (err.field === 'holdings' || err.field === 'activities') {
          errorMsg = `Only one ${err.field} file is allowed`;
        } else {
          errorMsg = `Unexpected file field: '${err.field}'`;
        }
        break;
    }
  }

  res.status(statusCode).json({ message: errorMsg });
  // TODO: Improve logging in future
  console.error(err);
};

app.use(handleError);
