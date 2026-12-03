import Papa from 'papaparse';
import type { Activity } from '../models/portfolio.js';

import {
  formatCsvError,
  type ActivityFieldIssue,
  type ActivityRowIssues,
  type ActivityTimestampIssue,
  type ParseResult,
} from './csv-utils.js';

// Wealthsimple activity columns after numeric conversion by Papa Parse.
export interface ActivitiesCsvRow {
  effective_date: string;
  effective_time: string;
  settlement_date: string;
  account_id: string;
  account_name: string;
  account_type: string;
  activity_type: string;
  activity_sub_type: string;
  description: string;
  direction: string;
  symbol: string;
  name: string;
  currency: string;
  quantity: number;
  unit_price: number | null;
  commission: number | null;
  net_cash_amount: number;
}

export type ActivitiesParseResult = ParseResult<Activity[]>;

const requiredActivitiesFields: (keyof ActivitiesCsvRow)[] = [
  'effective_date',
  'effective_time',
  'settlement_date',
  'account_id',
  'account_name',
  'account_type',
  'activity_type',
  'activity_sub_type',
  'description',
  'direction',
  'symbol',
  'name',
  'currency',
  'quantity',
  'unit_price',
  'commission',
  'net_cash_amount',
];

// Fields that must contain non-empty values for each observed activity type.
const requiredTradeFields: (keyof ActivitiesCsvRow)[] = [...requiredActivitiesFields];

const requiredMoneyMovementFields: (keyof ActivitiesCsvRow)[] = [
  'effective_date',
  'effective_time',
  'account_id',
  'account_name',
  'account_type',
  'activity_type',
  'activity_sub_type',
  'description',
  'currency',
  'quantity',
  'net_cash_amount',
];

const requiredDividendsFields: (keyof ActivitiesCsvRow)[] = [
  'effective_date',
  'effective_time',
  'account_id',
  'account_name',
  'account_type',
  'activity_type',
  'activity_sub_type',
  'description',
  'symbol',
  'name',
  'currency',
  'quantity',
  'net_cash_amount',
];

const numericActivitiesFields = {
  quantity: true,
  unit_price: true,
  commission: true,
  net_cash_amount: true,
} satisfies Partial<Record<keyof ActivitiesCsvRow, boolean>>;

function hasValidActivityFieldType(field: keyof ActivitiesCsvRow, value: unknown): boolean {
  if (field in numericActivitiesFields) {
    return (
      (typeof value === 'number' && Number.isFinite(value)) ||
      (value === null && (field === 'unit_price' || field === 'commission'))
    );
  }
  return typeof value === 'string';
}

function isActivityRow(value: unknown): value is ActivitiesCsvRow {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const row = value as Record<string, unknown>;

  return requiredActivitiesFields.every((field) => hasValidActivityFieldType(field, row[field]));
}

/** Checks a YYYY-MM-DD date, including whether the calendar date exists. */
function isValidActivityDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const midnight = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(midnight.getTime()) && midnight.toISOString().slice(0, 10) === date;
}

function normalizeActivity(row: ActivitiesCsvRow): Activity {
  return {
    effectiveDate: row.effective_date,
    effectiveTime: row.effective_time,
    settlementDate: row.settlement_date,
    accountId: row.account_id,
    accountName: row.account_name,
    accountType: row.account_type,
    activityType: row.activity_type,
    activitySubType: row.activity_sub_type,
    description: row.description,
    direction: row.direction,
    symbol: row.symbol,
    name: row.name,
    currency: row.currency,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    commission: row.commission,
    netCashAmount: row.net_cash_amount,
  };
}

export function parseActivitiesFile(fileBufferString: string): ActivitiesParseResult {
  if (fileBufferString.trim() === '') {
    return { ok: false, diagnostics: [], parsingError: 'The CSV file is empty' };
  }

  const { data, errors, meta } = Papa.parse<ActivitiesCsvRow>(fileBufferString, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: numericActivitiesFields,
  });

  const reject = (parsingError: string): ActivitiesParseResult => ({
    ok: false,
    diagnostics: errors,
    parsingError,
  });

  if (data.length === 0) {
    return reject('No activities found');
  }

  const csvError = errors.length > 0 ? errors[0] : null;
  if (csvError) {
    return reject(formatCsvError(csvError));
  }

  const headers = meta.fields ?? [];
  const missingFields = requiredActivitiesFields.filter((field) => !headers.includes(field));
  if (missingFields.length > 0) {
    return reject(`Missing required columns: ${missingFields.join(', ')}`);
  }

  // row by row validation below
  const rowIssues = validateActivitiesReport(data);

  if (rowIssues.length > 0) {
    return {
      ok: false,
      diagnostics: errors,
      parsingError: 'Some activity rows need correction',
      issues: rowIssues,
    };
  }
  return {
    ok: true,
    data: data.map(normalizeActivity),
  };
}

export function validateActivitiesReport(rows: unknown[]): ActivityRowIssues[] {
  const issues: ActivityRowIssues[] = [];

  for (const [index, row] of rows.entries()) {
    if (!isActivityRow(row)) {
      const values =
        typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {};
      const invalidFields = requiredActivitiesFields.filter(
        (field) => !hasValidActivityFieldType(field, values[field]),
      );
      const invalidStringFields = invalidFields.filter(
        (field) => !(field in numericActivitiesFields),
      );
      const invalidNumberFields = invalidFields.filter((field) => field in numericActivitiesFields);
      const messages: string[] = [];
      if (invalidStringFields.length > 0) {
        messages.push(`Expected string values for: ${invalidStringFields.join(', ')}`);
      }
      if (invalidNumberFields.length > 0) {
        messages.push(`Expected finite numeric values for: ${invalidNumberFields.join(', ')}`);
      }

      issues.push({
        record: index + 1,
        fieldIssues: {
          fields: invalidFields,
          code: 'INVALID_TYPE',
          message: messages.join('. '),
        },
        timestampIssues: [],
      });
      continue;
    }

    const fieldIssues = validateActivitiesRequiredFields(row);
    const timestampIssues = validateActivityTimestamps(row);

    if (fieldIssues !== null || timestampIssues.length > 0) {
      issues.push({
        record: index + 1,
        fieldIssues,
        timestampIssues,
      });
    }
  }
  return issues;
}

function validateActivitiesRequiredFields(row: ActivitiesCsvRow): ActivityFieldIssue | null {
  let requiredFields: (keyof ActivitiesCsvRow)[];

  if (row.activity_type.trim() === '') {
    return {
      fields: ['activity_type'],
      code: 'REQUIRED_FIELD',
      message: `Activity type is empty.`,
    };
  }

  switch (row.activity_type) {
    case 'MoneyMovement':
      requiredFields = requiredMoneyMovementFields;
      break;
    case 'Trade':
      requiredFields = requiredTradeFields;
      break;
    case 'Dividend':
      requiredFields = requiredDividendsFields;
      break;
    default:
      // Possibility of data being incomplete. Create explicit log for any activity type unknown to me.
      return {
        fields: ['activity_type'],
        code: 'UNKNOWN_ACTIVITY_TYPE',
        message: `Unknown activity type: "${row.activity_type}"`,
      };
  }

  const emptyRequiredFields = requiredFields.filter((field) => {
    const value = row[field];
    return value === null || (typeof value === 'string' && value.trim() === '');
  });

  if (emptyRequiredFields.length === 0) {
    return null;
  }

  return {
    fields: emptyRequiredFields,
    code: 'REQUIRED_FIELD',
    message: 'Required values empty',
  };
}

const activityTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

function validateActivityTimestamps(row: ActivitiesCsvRow): ActivityTimestampIssue[] {
  const issues: ActivityTimestampIssue[] = [];
  if (row.effective_date.trim() !== '' && !isValidActivityDate(row.effective_date)) {
    issues.push({
      field: 'effective_date',
      code: 'INVALID_DATE',
      message: 'Effective date must be a valid date in YYYY-MM-DD format',
    });
  }

  if (row.effective_time.trim() !== '' && !activityTimePattern.test(row.effective_time)) {
    issues.push({
      field: 'effective_time',
      code: 'INVALID_TIME',
      message: 'Effective time must be a valid time in HH:mm:ss format',
    });
  }

  // Blank settlement dates are allowed here.
  // Activity-specific validation decides when one is required.
  if (row.settlement_date.trim() !== '' && !isValidActivityDate(row.settlement_date)) {
    issues.push({
      field: 'settlement_date',
      code: 'INVALID_DATE',
      message: 'Settlement date must be a valid date in YYYY-MM-DD format',
    });
  }
  return issues;
}
