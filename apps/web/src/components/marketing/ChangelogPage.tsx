import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import MarketingLayout from './MarketingLayout';
import ChangelogList from './ChangelogList';

export default function ChangelogPage() {
  useDocumentTitle('Changelog');

  return (
    <MarketingLayout title="Changelog">
      <p>Product notes for the hosted app. Engineering detail lives in the repository docs.</p>
      <ChangelogList />
    </MarketingLayout>
  );
}
