import type { AgentChartRequest, AgentTableRequest } from '../chat/agent/chat-agent-context';

type Rows = Record<string, unknown>[];

/** One question of the example chat: its queries, and the words around what they return. */
export interface SampleTurn {
  question: string;
  queries: { sql: string; purpose: string }[];
  /** Written from the rows, so the sentence always agrees with the chart. */
  answer: (...results: Rows[]) => string;
  tables?: AgentTableRequest[];
  charts: AgentChartRequest[];
  followUps?: string[];
}

export const SAMPLE_NAME = 'Brightcup sample';
export const SAMPLE_DATASOURCE = 'Brightcup shop';
export const SAMPLE_DASHBOARD = 'Shop overview';
export const SAMPLE_CHAT = 'Example: how is the shop doing?';

const money = (value: unknown) => `$${Math.round(Number(value)).toLocaleString('en-US')}`;
const percent = (value: unknown) => `${Math.round(Number(value))}%`;
const monthName = (month: unknown) => new Date(`${String(month)}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Eleven whole months and the running one. */
const LAST_YEAR = "ordered_at >= DATE_FORMAT(CURDATE() - INTERVAL 11 MONTH, '%Y-%m-01')";

export const SAMPLE_STORY: SampleTurn[] = [
  {
    question: 'How did revenue do over the last 12 months?',
    queries: [
      { purpose: 'Totals', sql: `SELECT SUM(total) AS revenue, COUNT(*) AS orders, AVG(total) AS average_order\nFROM orders\nWHERE status = 'Paid' AND ${LAST_YEAR}` },
      { purpose: 'By month', sql: `SELECT DATE_FORMAT(ordered_at, '%Y-%m') AS month, SUM(total) AS revenue\nFROM orders\nWHERE status = 'Paid' AND ${LAST_YEAR}\nGROUP BY month\nORDER BY month` },
    ],
    answer: ([total], months) => {
      const best = months.reduce((a, b) => (Number(b.revenue) > Number(a.revenue) ? b : a));
      return `Paid orders brought in **${money(total.revenue)}** over the last 12 months. **${monthName(best.month)}** was the best month, at ${money(best.revenue)}.`;
    },
    tables: [{ resultId: 'r1' }],
    charts: [{ resultId: 'r2', chartType: 'Line Chart', x: 'month', y: 'revenue', title: 'Revenue by month' }],
  },
  {
    question: 'Which product categories earn the most?',
    queries: [
      {
        purpose: 'Revenue by category',
        sql: `SELECT p.category, SUM(i.quantity * i.unit_price) AS revenue\nFROM order_items i\nJOIN orders o ON o.id = i.order_id\nJOIN products p ON p.id = i.product_id\nWHERE o.status = 'Paid' AND o.${LAST_YEAR}\nGROUP BY p.category\nORDER BY revenue DESC`,
      },
    ],
    answer: (rows) => {
      const all = rows.reduce((sum, r) => sum + Number(r.revenue), 0);
      return `**${String(rows[0].category)}** lead with ${money(rows[0].revenue)}, ${percent((100 * Number(rows[0].revenue)) / all)} of revenue.`;
    },
    charts: [{ resultId: 'r1', chartType: 'Bar Chart', x: 'revenue', y: 'category', title: 'Revenue by category' }],
  },
  {
    question: 'Where do orders come from?',
    queries: [{ purpose: 'Orders by channel', sql: `SELECT channel, COUNT(*) AS orders\nFROM orders\nWHERE ${LAST_YEAR}\nGROUP BY channel\nORDER BY orders DESC` }],
    answer: (rows) => {
      const all = rows.reduce((sum, r) => sum + Number(r.orders), 0);
      return `**${String(rows[0].channel)}** takes ${percent((100 * Number(rows[0].orders)) / all)} of orders, then ${String(rows[1].channel)} with ${percent((100 * Number(rows[1].orders)) / all)}.`;
    },
    charts: [{ resultId: 'r1', chartType: 'Doughnut Chart', x: 'channel', y: 'orders', title: 'Orders by channel' }],
  },
  {
    question: 'Which products get refunded most?',
    queries: [
      {
        purpose: 'Refund rate by product',
        sql: `SELECT p.name AS product, 100 * SUM(o.status = 'Refunded') / COUNT(*) AS refund_rate\nFROM order_items i\nJOIN orders o ON o.id = i.order_id\nJOIN products p ON p.id = i.product_id\nWHERE o.${LAST_YEAR}\nGROUP BY p.name\nORDER BY refund_rate DESC\nLIMIT 6`,
      },
      { purpose: 'Refund rate overall', sql: `SELECT 100 * SUM(status = 'Refunded') / COUNT(*) AS refund_rate\nFROM orders\nWHERE ${LAST_YEAR}` },
    ],
    answer: (rows, [overall]) =>
      `**${String(rows[0].product)}** stands out: ${percent(rows[0].refund_rate)} of the orders it is in were refunded, against ${percent(overall.refund_rate)} across the shop.`,
    charts: [{ resultId: 'r1', chartType: 'Bar Chart', x: 'refund_rate', y: 'product', title: 'Refund rate by product (%)' }],
    followUps: ['How has the Burr Grinder Mini refund rate changed by month?', 'Which countries buy the most espresso machines?'],
  },
];
