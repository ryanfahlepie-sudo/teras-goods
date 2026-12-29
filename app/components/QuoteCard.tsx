import { rupiah } from '../../lib/money.ts';
import type { Quote } from '../../lib/quoteShape.ts';

export function QuoteCard({ quote }: { quote: Quote }) {
  return (
    <div className="quote">
      <div className="quote-head">Price from the store <span>{quote.reference}</span></div>
      <table>
        <tbody>
          {quote.lines.map((line) => (
            <tr key={line.productId}><td>{line.quantity} × {line.name}</td><td>{rupiah(line.lineTotal)}</td></tr>
          ))}
          <tr><td>Shipping to {quote.city}, {quote.billedKg} kg</td><td>{rupiah(quote.shipping)}</td></tr>
          <tr className="quote-total"><td>Total</td><td>{rupiah(quote.total)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}
