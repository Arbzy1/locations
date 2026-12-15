import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { GUIDES } from '../../content/guide-list';
import { GUIDE_BODIES } from '../../content/guides';
import { Button } from '../ui/button';
import MarketingLayout from './MarketingLayout';

function setMeta(title: string, description: string) {
  document.title = `${title} · Locations`;
  let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
  if (!tag) {
    tag = document.createElement('meta');
    tag.name = 'description';
    document.head.appendChild(tag);
  }
  tag.content = description;
}

/** /guides and /guides/:slug: plain how-to pages people find from search. */
export default function GuidesPage() {
  const { slug } = useParams();
  const guide = GUIDES.find((g) => g.slug === slug);

  useEffect(() => {
    if (guide) setMeta(guide.title, guide.description);
    else setMeta('Google Timeline guides', 'How to export, view, keep and use your Google Maps Timeline history.');
  }, [guide]);

  if (slug && !guide) {
    return (
      <MarketingLayout title="Guide not found">
        <p>
          That guide does not exist. <Link to="/guides" className="text-accent underline">See all guides</Link>.
        </p>
      </MarketingLayout>
    );
  }

  if (!guide) {
    return (
      <MarketingLayout title="Google Timeline guides">
        <ul className="max-w-2xl space-y-4">
          {GUIDES.map((g) => (
            <li key={g.slug}>
              <Link to={`/guides/${g.slug}`} className="inline-flex min-h-11 items-center font-display text-base font-semibold text-text hover:text-accent">
                {g.title}
              </Link>
              <p>{g.description}</p>
            </li>
          ))}
        </ul>
      </MarketingLayout>
    );
  }

  const others = GUIDES.filter((g) => g.slug !== guide.slug).slice(0, 3);
  return (
    <MarketingLayout title={guide.title}>
      <article className="max-w-2xl space-y-3 text-base">
        <p className="text-text">{guide.description}</p>
        {GUIDE_BODIES[guide.slug]}
      </article>
      <div className="max-w-2xl space-y-3 border-t border-border pt-6">
        <Button title="See your Timeline file on a map, without an account" asChild>
          <Link to="/view">Open the free Timeline viewer</Link>
        </Button>
        <h2 className="pt-2 font-semibold text-text">More guides</h2>
        <ul className="space-y-1">
          {others.map((g) => (
            <li key={g.slug}>
              <Link to={`/guides/${g.slug}`} className="text-accent underline">
                {g.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </MarketingLayout>
  );
}
