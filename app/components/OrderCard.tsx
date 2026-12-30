import { rupiah } from '../../lib/money.ts';
import type { Order } from '../../lib/quoteShape.ts';

export function OrderCard({ order }: { order: Order }) {
  return (
    <div className="quote order">
      <div className="quote-head">Demo order placed <span>{order.orderNumber}</span></div>
      <table>
        <tbody>
          <tr className="quote-total"><td>Total</td><td>{rupiah(order.total)}</td></tr>
        </tbody>
      </table>
      <div>Nothing was charged.</div>
    </div>
  );
}
