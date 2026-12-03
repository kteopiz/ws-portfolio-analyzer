import { Router, type Request, type Response } from 'express';

import { csvUpload } from '../middleware/csv-upload.js';
import {
  isHoldingRow,
  isHoldingsDateRow,
  parseHoldingsFile,
  type HoldingsParseResult,
} from '../parsers/holdings.js';
import { parseActivitiesFile, type ActivitiesParseResult } from '../parsers/activities.js';

import { type ParseError } from 'papaparse';

export const micToYahooSuffix = (mic: string): string | null => {
  switch (mic) {
    case 'XTSE':
      return '.TO';
    case 'XTSX':
      return '.V';
    case 'NEOE':
      return '.NE';
    case 'XCNQ':
      return '.CN';
    case 'XNYS':
    case 'XNAS':
    case 'BATS':
      return '';
    // Cash has no MIC
    default:
      return null;
  }
};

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

  const createKey = (rawSymbol: string, name: string): string =>
    `${rawSymbol.trim().toUpperCase()}::${name.trim()}`;

  // HOLDINGS

  // next issues to consider
  // multi account? must select one -> one must exist
  // spaces in date between holdings and acts -> must ideally end on the same date else flaws in snapshot
  //  - how to normalize dates for comparison

  // shortcomings due to lack of data
  // security type we know of "EQUITY", "CURRENCY", EXCHANGE_TRADED_FUND could be others

  // TBD on how we will handle this
  // const warnings = {};
  // const erros = {};

  const holdingToSuffixSymbol = new Map<string, string>();
  let holdingTimestamp = '';
  const currencies = new Map<[string, string], number>();

  holdingsResult.data.forEach((holding) => {
    if (isHoldingRow(holding)) {
      const {
        MIC,
        Symbol,
        Name,
        Quantity,
        'Security Type': securityType,
        'Account Number': accountNumber,
      } = holding;
      if (securityType === 'CURRENCY') {
        currencies.set([accountNumber, Symbol], Quantity);
      } else if (['EQUITY', 'EXCHANGE_TRADED_FUND'].includes(securityType)) {
        const key = createKey(Symbol, Name);
        const yahooSuffix = micToYahooSuffix(MIC);
        if (yahooSuffix === null) {
          // if unknown MIC flag error to mark it -> want to know
          // smth error...
        } else {
          const symbolWithSuffix = Symbol.endsWith(yahooSuffix) ? Symbol : Symbol + yahooSuffix;
          holdingToSuffixSymbol.set(key, symbolWithSuffix);
        }
      } else {
        // unknown security type... flag it to so we and user know we cannot/are not using it
        // smth error...
      }
    } else if (isHoldingsDateRow(holding)) {
      // TODO: Normalize this to be comparable to activities time stamp
      holdingTimestamp = holding['Account Name'];
    } else {
      // defensive programming
      // smth error... unknown row got through
    }
  });

  const unknownSymbols = new Map<string, { symbol: string; name: string }>();

  activitiesResult.data.forEach((activity) => {
    const { symbol, name, activity_type: activityType } = activity;

    // Money movements without a security don't need ticker resolution.
    if (activityType === 'MoneyMovement' && symbol.trim() === '' && name.trim() === '') {
      return;
    }

    const key = createKey(symbol, name);

    if (!holdingToSuffixSymbol.has(key)) {
      unknownSymbols.set(key, { symbol, name });
    }
  });

  return res.status(200).end();
});
