import { useState, type JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { FoldToggle } from './collapsible.js';
import { saveCsv } from './csv.js';

// → docs/spec/insights.md#records

type RecordTable = InsightsPagePayload['page']['records'][number];

const RECORD_ROWS = 50;

export function RecordsSection({ records }: { records: readonly RecordTable[] }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <div className="cn-ins-card cn-ins-records">
        <FoldToggle subject="insights" open={open} onToggle={setOpen} label="Records" logClose={false} />
        {open && (
          <div className="cn-ins-recs">
            {records.length === 0 && <p className="cn-ins-quiet">No records this week.</p>}
            {records.map((table) => (
              <RecordView key={table.key} table={table} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RecordView({ table }: { table: RecordTable }): JSX.Element {
  const shown = table.rows.slice(0, RECORD_ROWS);
  return (
    <div className="cn-ins-rec">
      <div className="cn-ins-rec-head">
        <h4>{table.title}</h4>
        <span className="cn-ins-quiet">
          {table.rows.length > shown.length
            ? `the first ${shown.length} of ${table.rows.length} rows`
            : `${table.rows.length} rows`}
        </span>
        <Button
          ghost
          size="small"
          usage="insights.send"
          title={`Every row of ${table.title.toLowerCase()} as CSV`}
          onClick={() => saveCsv(`lubbdubb-${table.key}`, [table.columns, ...table.rows])}
        >
          .csv
        </Button>
      </div>
      <div className="cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} className={typeof cell === 'number' ? 'num' : undefined}>
                    {cell ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
