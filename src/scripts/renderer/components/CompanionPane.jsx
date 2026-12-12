import IndexCards from './IndexCards.jsx';
import OutlineView from './OutlineView.jsx';
import BeatBoard from './BeatBoard.jsx';
import PagePreviewPane from './PagePreviewPane.jsx';

/** One mounted view, whether it fills the editor, splits it or follows a fold. */
export default function CompanionPane({ editor, pane, embedded, onClose }

) {
  return <div className={`companion-pane split-pane split-pane-${pane}${embedded ? ' is-companion' : ''}`}>
    {pane === 'index-cards' && <IndexCards editor={editor} variant={embedded ? 'split' : 'view'} onRequestClose={onClose} />}
    {pane === 'outline' && <OutlineView editor={editor} embedded={embedded} onRequestClose={onClose} />}
    {pane === 'beat-board' && <BeatBoard editor={editor} embedded={embedded} onRequestClose={onClose} />}
    {pane === 'page-view' && <PagePreviewPane editor={editor} onRequestClose={onClose} />}
  </div>;
}
