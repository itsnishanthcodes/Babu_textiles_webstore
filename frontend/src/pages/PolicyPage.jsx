import React from 'react';
import { PageHeader } from '../components/Heritage';
import { useShop } from '../context/ShopContext';
import { useSeo } from '../lib/seo';
import { POLICIES, POLICIES_ARE_DRAFTS, POLICY_DATE } from '../content/policies';
import '../styles/policy.css';

/** Shows [[bracketed]] text as a highlighted gap for the owner to fill in or confirm. */
function PolicyText({ children }) {
  return children
    .split(/\[\[(.+?)\]\]/)
    .map((part, i) => (i % 2 ? <mark key={i}>[{part}]</mark> : part));
}

export default function PolicyPage({ policyId }) {
  const { navigate } = useShop();
  const policy = POLICIES[policyId];
  useSeo({ title: policy.label, description: policy.summary, path: `/${policyId}`, noindex: POLICIES_ARE_DRAFTS });

  return (
    <>
      <PageHeader
        kicker="Good to know"
        title={policy.title}
        script={policy.script}
        sub={policy.summary}
        crumbs={
          <>
            <button type="button" onClick={() => navigate('home')}>Home</button>
            <span>/</span>
            <b>{policy.label}</b>
          </>
        }
      />
      <div className="ds-wrap ds-policy">
        {POLICIES_ARE_DRAFTS ? (
          <p className="ds-policy__draft">
            Draft. Fill in or confirm the highlighted parts, and have the page checked before launch.
          </p>
        ) : (
          <p className="ds-policy__date">Last updated {POLICY_DATE}</p>
        )}
        {policy.sections.map((s) => (
          <section key={s.heading}>
            <h2>{s.heading}</h2>
            {s.body?.map((p) => (
              <p key={p}><PolicyText>{p}</PolicyText></p>
            ))}
            {s.list && (
              <ul>
                {s.list.map((item) => (
                  <li key={item}><PolicyText>{item}</PolicyText></li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
