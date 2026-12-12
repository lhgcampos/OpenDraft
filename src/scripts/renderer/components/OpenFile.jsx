import React, { useEffect, useMemo, useState } from 'react';
import { ModalOverlay } from './ModalOverlay.jsx';
import { useTranslation } from 'react-i18next';
import { compareText, formatDate } from '../i18n/format.js';
import { FaChevronRight, FaSearch, FaThLarge } from 'react-icons/fa';
import { api } from '../services/api.js';

import Select from './Select.jsx';


const SORT_KEYS = ['updated_desc', 'updated_asc', 'created_desc', 'name_asc', 'name_desc'];

function compareScripts(a, b, sort) {
  switch (sort) {
    case 'name_asc':
      return compareText(a.title, b.title);
    case 'name_desc':
      return compareText(b.title, a.title);
    case 'updated_asc':
      return (a.updated_at || '').localeCompare(b.updated_at || '');
    case 'created_desc':
      return (b.created_at || '').localeCompare(a.created_at || '');
    case 'updated_desc':
    default:
      return (b.updated_at || '').localeCompare(a.updated_at || '');
  }
}

const OpenFile = ({ onOpen, onClose, onManageProjects, onManageProject }) => {
  const { t } = useTranslation(['projects', 'common']);

  const sortLabel = (key) => {
    switch (key) {
      case 'updated_asc': return t('open.sort.updatedAsc');
      case 'created_desc': return t('open.sort.createdDesc');
      case 'name_asc': return t('open.sort.nameAsc');
      case 'name_desc': return t('open.sort.nameDesc');
      case 'updated_desc':
      default: return t('open.sort.updatedDesc');
    }
  };

  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('updated_desc');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setGroups([]);

    (async () => {
      try {
        const projects = await api.listProjects();
        const all = await Promise.all(
          projects.map(async (project) => {
            try {
              const scripts = await api.listScripts(project.id);
              return { project, scripts };
            } catch {
              return { project, scripts: [] };
            }
          }),
        );
        if (!cancelled) {
          setGroups(all.filter((g) => g.scripts.length > 0));
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || t('open.loadFailed'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, []);

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = groups
      .map((g) => {
        const projectMatch = q && g.project.name.toLowerCase().includes(q);
        const scripts = g.scripts
          .filter((s) => !q || projectMatch || s.title.toLowerCase().includes(q))
          .slice()
          .sort((a, b) => compareScripts(a, b, sort));
        return { project: g.project, scripts };
      })
      .filter((g) => g.scripts.length > 0);
    return filtered;
  }, [groups, query, sort]);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') onClose();
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box open-from-project-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="dialog-header">{t('common:open')}</div>

        <div className="open-file-controls">
          <div className="open-file-search-row">
            <div className="open-file-search">
              <FaSearch className="open-file-search-icon" aria-hidden="true" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('open.searchPlaceholder')}
                autoFocus
              />
            </div>
            <Select
              className="open-file-sort"
              value={sort}
              onChange={(e) => setSort(e.target.value )}
              aria-label={t('open.sortLabel')}
            >
              {SORT_KEYS.map((key) => (
                <option key={key} value={key}>{sortLabel(key)}</option>
              ))}
            </Select>
          </div>
        </div>

        <div
          className="dialog-body"
          style={{ maxHeight: 440, overflow: 'auto', padding: '8px 16px 16px' }}
        >
          {loading ? (
            <div className="open-file-empty">{t('common:loading')}</div>
          ) : error ? (
            <div className="open-file-error">{error}</div>
          ) : visibleGroups.length === 0 ? (
            <div className="open-file-empty">
              {query
                ? t('open.noMatch', { query })
                : t('open.emptyLocal')}
            </div>
          ) : (
            visibleGroups.map((g) => (
              <div key={g.project.id} style={{ marginBottom: 12 }}>
                <div className="open-project-group-header open-project-group-header--manage">
                  <span>{g.project.name}</span>
                  {onManageProject && (
                    <button
                      type="button"
                      className="open-project-manage"
                      onClick={() => onManageProject(g.project)}
                      title={t('open.manageProjectTitle', { name: g.project.name })}
                    >
                      {t('open.manage')} <FaChevronRight aria-hidden="true" />
                    </button>
                  )}
                </div>
                {g.scripts.map((s) => (
                  <div
                    key={s.id}
                    className="open-project-item"
                    onClick={() => onOpen(g.project.id, g.project, s.id, s.title)}
                  >
                    <span className="open-project-name">{s.title}</span>
                    <span className="open-project-date">
                      {formatDate(s.updated_at, { year: 'numeric', month: 'numeric', day: 'numeric' })}
                    </span>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div className={`dialog-actions${onManageProjects ? ' open-file-actions' : ''}`}>
          {onManageProjects && (
            <span className="open-file-manage-hint">
              {t('open.manageHint')}
              <button
                type="button"
                className="open-file-manage-link"
                onClick={onManageProjects}
              >
                <FaThLarge aria-hidden="true" /> {t('open.manageProjects')}
              </button>
            </span>
          )}
          <button onClick={onClose}>{t('common:cancel')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default OpenFile;
