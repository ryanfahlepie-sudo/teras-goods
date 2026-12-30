import { rupiah } from '../../lib/money.ts';
import type { Order } from '../../lib/quoteShape.ts';

export function OrderCard({ order }: { order: Order }) {
  const repeat = order.sameOrderAsBefore !== undefined;
  return (
    <div className="quote order">
      <div className="quote-head">{repeat ? 'Same order as before' : 'Demo order placed'} <span>{order.orderNumber}</span></div>
      <table>
        <tbody>
          <tr className="quote-total"><td>Total</td><td>{rupiah(order.total)}</td></tr>
        </tbody>
      </table>
      <div>{repeat && 'No second order was placed. '}Nothing was charged.</div>
    </div>
  );
}
