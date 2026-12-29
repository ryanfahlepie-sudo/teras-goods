import { PRODUCTS, SHIPPING_PER_KG } from '../lib/catalog.ts';
import { rupiah } from '../lib/money.ts';
import { ProductArt } from './components/ProductArt.tsx';
import { ShopChat } from './components/ShopChat.tsx';

export default function Home() {
  return (
    <>
      <header><b>Teras Goods</b></header>
      <main>
        <section className="intro">
          <h1>Mugs, coffee and brewing gear</h1>
          <p>
            Shipped from Tangerang to eight cities in Indonesia. This is a sample store: orders are not real and
            nothing is charged.
          </p>
          <ShopChat />
        </section>
        <ul className="store-grid">
          {PRODUCTS.map((product) => (
            <li key={product.id} className={product.stock ? undefined : 'out'}>
              <ProductArt product={product} />
              <h2>{product.name}</h2>
              <p className="price">{rupiah(product.price)}</p>
              <p className="stock">{product.stock ? `${product.stock} in stock` : 'Sold out'}</p>
            </li>
          ))}
        </ul>
        <section className="ship">
          <h2>Shipping per kilogram</h2>
          <table>
            <tbody>
              {[...SHIPPING_PER_KG].map(([city, rate]) => <tr key={city}><td>{city}</td><td>{rupiah(rate)}</td></tr>)}
            </tbody>
          </table>
          <p>The weight of an order is rounded up to the next kilogram.</p>
        </section>
      </main>
    </>
  );
}
