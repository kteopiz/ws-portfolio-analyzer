import { Router, type Request, type Response } from 'express';

import { csvUpload } from '../middleware/csv-upload.js';
import { parseHoldingsFile, type HoldingsParseResult } from '../parsers/holdings.js';
import { parseActivitiesFile, type ActivitiesParseResult } from '../parsers/activities.js';

import { type ParseError } from 'papaparse';

export const uploadRouter = Router();

uploadRouter.post('/uploads', csvUpload(), (req: Request, res: Response) => {
  if (!req.files || Array.isArray(req.files)) {
    return res.status(400).json({ message: 'No file uploaded' });
  }

  const holdingsFile = req.files['holdings']?.[0];
  const activitiesFile = req.files['activities']?.[0];

  if (!holdingsFile || !activitiesFile) {
    return res.status(400).json({
      message: 'Both holdings and activities files are required',
    });
  }

  const rawHoldingsFile = holdingsFile.buffer.toString('utf8');
  const rawActivitiesFile = activitiesFile.buffer.toString('utf8');

  const holdingsResult: HoldingsParseResult = parseHoldingsFile(rawHoldingsFile);
  const activitiesResult: ActivitiesParseResult = parseActivitiesFile(rawActivitiesFile);

  let parsingErrorMessage = '';
  let issues = null;
  const diagnostics: {
    holdingsErrors: ParseError[] | null;
    activitiesErrors: ParseError[] | null;
  } = {
    holdingsErrors: null,
    activitiesErrors: null,
  };

  if (!holdingsResult.ok) {
    diagnostics['holdingsErrors'] = holdingsResult.diagnostics;
    parsingErrorMessage = parsingErrorMessage + holdingsResult.parsingError;
  }

  if (!activitiesResult.ok) {
    diagnostics['activitiesErrors'] = activitiesResult.diagnostics;
    issues = activitiesResult.issues;
    if (parsingErrorMessage !== '') {
      parsingErrorMessage = parsingErrorMessage + '; ' + activitiesResult.parsingError;
    } else {
      parsingErrorMessage = activitiesResult.parsingError;
    }
  }

  if (!holdingsResult.ok || !activitiesResult.ok) {
    console.error(diagnostics);
    return res.status(422).json({
      message: parsingErrorMessage,
      issues: issues,
    });
  }

  return res
    .status(200)
    .json({ holdingsData: holdingsResult.data, activitiesData: activitiesResult.data });
});
