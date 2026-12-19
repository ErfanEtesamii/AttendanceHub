"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Feature = {
  id: string;
  name: string;
  description: string;
  monthly_price_toman: number;
  status: "available" | "soon";
};

function toman(n: number): string {
  return n.toLocaleString("fa-IR");
}

/** Landing-page add-on picker: live price total as the visitor toggles features.
 * Selecting here is informational (shows the price a plan + add-ons would cost);
 * the actual pick is repeated on the registration form, which posts it as
 * `requested_features` (see hub/backend/app/routers/companies.py). */
export function FeaturePicker({ basePriceLabel }: { basePriceLabel: string }) {
  const [catalog, setCatalog] = useState<Feature[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    api<Feature[]>("/companies/features-catalog")
      .then((data) => { if (alive) setCatalog(data); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);

  if (failed) return null; // landing page still works fine without this section
  if (!catalog) return <div className="lp-addons lp-addons-loading" aria-hidden="true" />;

  const total = catalog.filter((f) => selected.has(f.id)).reduce((sum, f) => sum + f.monthly_price_toman, 0);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  return (
    <div className="lp-addons">
      <header className="lp-addons-head">
        <h3>امکانات اضافه را انتخاب کنید</h3>
        <p>هر امکان یک هزینه‌ی ماهانه‌ی ثابت روی پلن انتخابی‌تان اضافه می‌کند؛ هر زمان می‌توانید از پنل شرکت تغییرشان دهید.</p>
      </header>
      <ul className="lp-addon-list">
        {catalog.map((f) => {
          const isSoon = f.status === "soon";
          const checked = selected.has(f.id);
          return (
            <li key={f.id} className={`lp-addon${checked ? " on" : ""}${isSoon ? " soon" : ""}`}>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isSoon}
                  onChange={() => toggle(f.id)}
                  aria-describedby={`addon-desc-${f.id}`}
                />
                <div>
                  <span className="lp-addon-name">
                    {f.name}
                    {isSoon && <em className="lp-addon-badge">به‌زودی</em>}
                  </span>
                  <span id={`addon-desc-${f.id}`} className="lp-addon-desc">{f.description}</span>
                </div>
                <span className="lp-addon-price">{toman(f.monthly_price_toman)} <small>تومان/ماه</small></span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="lp-addons-total">
        <span>{basePriceLabel}</span>
        <strong>{selected.size > 0 ? `+ ${toman(total)} تومان/ماه امکانات اضافه` : "بدون امکان اضافه"}</strong>
      </div>
    </div>
  );
}
