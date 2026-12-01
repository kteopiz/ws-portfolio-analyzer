import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../app.js';
import {
  validActivitiesCsv,
  expectedParsedActivities,
  csvWithTooFewFields,
  csvWithMultipleInvalidRows,
  reportWithActivityNumericValue,
} from '../test-fixtures/activities.js';
import {
  validHoldingsCsv,
  expectedParsedHoldings,
  csvWithMissingFooter,
} from '../test-fixtures/holdings.js';

const csvOptions = (field: string) => ({
  filename: `${field}.csv`,
  contentType: 'text/csv',
});

function uploadPair(holdings = validHoldingsCsv, activities = validActivitiesCsv) {
  return request(app)
    .post('/api/uploads')
    .attach('holdings', Buffer.from(holdings), csvOptions('holdings'))
    .attach('activities', Buffer.from(activities), csvOptions('activities'));
}

const validCsvByField = {
  holdings: validHoldingsCsv,
  activities: validActivitiesCsv,
};

const fields = ['holdings', 'activities'] as const;

describe('POST /api/uploads', () => {
  it('returns both parsed datasets for valid uploads', async () => {
    const response = await uploadPair();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      holdingsData: expectedParsedHoldings,
      activitiesData: expectedParsedActivities,
    });
  });

  it('returns 400 when no files are uploaded', async () => {
    const response = await request(app).post('/api/uploads');
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: 'No file uploaded' });
  });

  it.each(fields)('returns 400 when only %s is uploaded', async (field) => {
    const response = await request(app)
      .post('/api/uploads')
      .attach(field, Buffer.from(validCsvByField[field]), csvOptions(field));
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: 'Both holdings and activities files are required' });
  });

  it.each(fields)('returns 415 for unsupported %s MIME type', async (field) => {
    const other = field === 'holdings' ? 'activities' : 'holdings';
    const response = await request(app)
      .post('/api/uploads')
      .attach(field, Buffer.from(validCsvByField[field]), {
        ...csvOptions(field),
        contentType: 'text/plain',
      })
      .attach(other, Buffer.from(validCsvByField[other]), csvOptions(other));
    expect(response.status).toBe(415);
    expect(response.body).toEqual({ message: 'Please upload a CSV file' });
  });

  it.each(fields)('returns 413 when %s exceeds 5 MiB', async (field) => {
    const other = field === 'holdings' ? 'activities' : 'holdings';
    const response = await request(app)
      .post('/api/uploads')
      .attach(field, Buffer.alloc(5 * 1024 * 1024 + 1, 'x'), csvOptions(field))
      .attach(other, Buffer.from(validCsvByField[other]), csvOptions(other));
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ message: 'Each file must be smaller than 5 MiB' });
  });

  it.each(fields)('returns 400 for duplicate %s files', async (field) => {
    const response = await uploadPair().attach(
      field,
      Buffer.from(validCsvByField[field]),
      csvOptions(field),
    );
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: `Only one ${field} file is allowed` });
  });

  it('returns 400 for an unexpected file field', async () => {
    const response = await uploadPair().attach('other', Buffer.from('x'), csvOptions('other'));
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: "Unexpected file field: 'other'" });
  });

  it.each(fields)('returns 422 for empty %s', async (field) => {
    const response = await uploadPair(
      field === 'holdings' ? '' : validHoldingsCsv,
      field === 'activities' ? '' : validActivitiesCsv,
    );
    expect(response.status).toBe(422);
    expect(response.body.message).toBe('The CSV file is empty');
  });

  it('reports both errors when both uploads are invalid', async () => {
    const response = await uploadPair(csvWithMissingFooter, csvWithTooFewFields);
    expect(response.status).toBe(422);
    expect(response.body.message).toBe(
      'No date timestamp row exists; CSV record 1 has fewer columns than the header',
    );
  });

  it('returns 422 when holdings have no timestamp footer', async () => {
    const response = await uploadPair(csvWithMissingFooter);
    expect(response.status).toBe(422);
    expect(response.body).toEqual({ message: 'No date timestamp row exists', issues: null });
  });

  it('returns 422 for an activity CSV parsing error', async () => {
    const response = await uploadPair(validHoldingsCsv, csvWithTooFewFields);
    expect(response.status).toBe(422);
    expect(response.body).toEqual({ message: 'CSV record 1 has fewer columns than the header' });
  });

  it('returns activity numeric type issues', async () => {
    const response = await uploadPair(
      validHoldingsCsv,
      reportWithActivityNumericValue('quantity', 'abc'),
    );
    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      message: 'Some activity rows need correction',
      issues: [
        {
          record: 1,
          fieldIssues: {
            fields: ['quantity'],
            code: 'INVALID_TYPE',
            message: 'Expected finite numeric values for: quantity',
          },
          timestampIssues: [],
        },
      ],
    });
  });

  it('returns 422 with all row issues grouped under their original records', async () => {
    const response = await request(app)
      .post('/api/uploads')
      .attach('holdings', Buffer.from(validHoldingsCsv), csvOptions('holdings'))
      .attach('activities', Buffer.from(csvWithMultipleInvalidRows), {
        filename: 'invalid-rows.csv',
        contentType: 'text/csv',
      });

    expect(response.status).toBe(422);
    expect(response.body).toEqual({
      message: 'Some activity rows need correction',
      issues: [
        {
          record: 1,
          fieldIssues: {
            fields: ['symbol'],
            code: 'REQUIRED_FIELD',
            message: 'Required values empty',
          },
          timestampIssues: [],
        },
        {
          record: 3,
          fieldIssues: null,
          timestampIssues: [
            {
              field: 'effective_date',
              code: 'INVALID_DATE',
              message: 'Effective date must be a valid date in YYYY-MM-DD format',
            },
          ],
        },
        {
          record: 5,
          fieldIssues: {
            fields: ['commission'],
            code: 'REQUIRED_FIELD',
            message: 'Required values empty',
          },
          timestampIssues: [
            {
              field: 'effective_time',
              code: 'INVALID_TIME',
              message: 'Effective time must be a valid time in HH:mm:ss format',
            },
          ],
        },
      ],
    });
  });
});
