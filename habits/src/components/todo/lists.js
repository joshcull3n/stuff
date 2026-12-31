import React, { useCallback, useEffect, useRef, useState } from 'react';

// lists aren't stored on their own: a list is just the `category` text shared by its todos.
// names are compared without case or surrounding spaces, so "Work" and "work " are one list.
const listKey = (name) => (name || '').trim().toLowerCase();

export const sameList = (a, b) => Boolean(listKey(a)) && listKey(a) === listKey(b);

const OPEN_STATUSES = ['incomplete', 'snoozed'];

export const MAX_LIST_NAME = 24;

// every list the user has, with how many open todos it holds, most recently updated first:
// any change to one of its todos (adding, ticking, editing, archiving) moves a list to the front,
// whether or not it still has anything open.
export function getLists(todos) {
  const byKey = new Map();
  todos.forEach((todo) => {
    const key = listKey(todo.category);
    if (!key)
      return;
    const list = byKey.get(key) || { name: todo.category.trim(), open: 0, lastUpdated: 0, newestCreated: -1 };
    if (OPEN_STATUSES.includes(todo.status))
      list.open += 1;
    list.lastUpdated = Math.max(list.lastUpdated, todo.updated_date || todo.created_date || 0);
    // the name is taken from the newest todo, so a renamed spelling wins
    if ((todo.created_date || 0) >= list.newestCreated) {
      list.newestCreated = todo.created_date || 0;
      list.name = todo.category.trim();
    }
    byKey.set(key, list);
  });
  return [...byKey.values()].sort((a, b) => b.lastUpdated - a.lastUpdated);
}

// a single row of list chips that scrolls sideways with its scrollbar hidden.
// for desktop: the edges fade where there's more to see, arrows appear on hover,
// and a normal mouse wheel scrolls the row while the pointer is over it.
export const ListChips = ({ lists, value, onSelect, onNewList = null, allLabel = 'all', showCounts = true }) => {
  const trackRef = useRef(null);
  const [naming, setNaming] = useState(false); // typing a name for a new list
  const [newName, setNewName] = useState('');
  const namingDoneRef = useRef(false); // makes sure a search is only finished once

  const startNaming = () => {
    namingDoneRef.current = false;
    setNaming(true);
  };

  const finishNaming = (save) => {
    if (namingDoneRef.current)
      return;
    namingDoneRef.current = true;
    const name = newName.trim().slice(0, MAX_LIST_NAME);
    setNaming(false);
    setNewName('');
    if (save && name)
      onNewList(name);
  };

  // Esc closes the search even after you've clicked away from the box
  useEffect(() => {
    if (!naming)
      return;
    const onKey = (e) => { if (e.key === 'Escape') { namingDoneRef.current = true; setNaming(false); setNewName(''); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [naming]);

  // while naming a new list, the box doubles as a search: only lists containing the text stay in the row
  const query = naming ? listKey(newName) : '';
  const shownLists = query ? lists.filter((list) => listKey(list.name).includes(query)) : lists;

  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = trackRef.current;
    if (!el)
      return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((current) => (current.left === left && current.right === right) ? current : { left, right });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    updateEdges();
    if (!el || typeof ResizeObserver === 'undefined')
      return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateEdges, lists]);

  // turn an up/down wheel into sideways scrolling, but hand it back to the page
  // once the row can't move any further that way
  useEffect(() => {
    const el = trackRef.current;
    if (!el)
      return;
    const onWheel = (e) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY))
        return; // trackpads already scroll sideways
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0)
        return;
      const next = Math.min(max, Math.max(0, el.scrollLeft + e.deltaY));
      if (next === el.scrollLeft)
        return;
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);


  // show the matches from the start of the row as the search changes
  useEffect(() => {
    if (trackRef.current)
      trackRef.current.scrollLeft = 0;
    updateEdges();
  }, [query, updateEdges]);

  // if the selected list is out of view (picked from a todo's list label or from search),
  // bring the start of its chip into view. a chip you clicked in the row is already visible, so it doesn't move.
  // (declared after the search reset above so it runs after it when both change at once)
  useEffect(() => {
    const track = trackRef.current;
    const chip = track?.querySelector('.listChip.on');
    if (track && chip) {
      const chipLeft = chip.offsetLeft; // the track is the chips' offset parent
      const chipRight = chipLeft + chip.offsetWidth;
      // a sliver under the edge fade doesn't count as visible
      const shown = Math.min(chipRight, track.scrollLeft + track.clientWidth) - Math.max(chipLeft, track.scrollLeft);
      const hidden = shown < Math.min(40, chip.offsetWidth);
      if (hidden)
        track.scrollLeft = Math.max(0, chipLeft - 28); // clear of the left edge fade
    }
    updateEdges();
  }, [value, updateEdges]);

  const scrollByPage = (direction) => {
    const el = trackRef.current;
    if (el)
      el.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: 'smooth' });
  };

  const chip = (name, label, extraClass = '', count = null) => {
    const on = name ? sameList(name, value) : !value;
    return (
      <button
        type="button"
        key={name || '__all'}
        className={`listChip${on ? ' on' : ''}${extraClass}`}
        aria-pressed={on}
        // while searching, keep focus in the box so its blur doesn't create a list before this click lands
        onMouseDown={naming ? (e) => e.preventDefault() : undefined}
        onClick={() => {
          const fromSearch = naming;
          if (naming)
            finishNaming(false);
          onSelect(name, { fromSearch });
        }}
      >
        {label}
        { count ? <span className="listChipCount">{count}</span> : null }
      </button>
    );
  };

  return (
    <div className="listChips">
      {/* "new list" (or its find-or-add box) stays put at the left; only the lists after the pipe scroll */}
      { onNewList && (
        <div className="listChipFixed">
          { naming
            ? (
              <input
                className="listChipInput"
                autoFocus
                placeholder="find or add list"
                value={newName}
                maxLength={MAX_LIST_NAME}
                size={Math.min(Math.max(newName.length, 14), MAX_LIST_NAME)}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); finishNaming(true); }
                }}
              />
            )
            : <button type="button" className="listChip newListChip" onClick={startNaming}>new list</button>
          }
          {/* the search stays open when you click or tap elsewhere; × (or Esc) closes it */}
          { naming && (
            <button type="button" className="listChipClose" aria-label="close list search" onClick={() => finishNaming(false)}>×</button>
          ) }
          <span className="listChipDivider" aria-hidden="true" />
        </div>
      ) }
      <div className={`listChipScroller${edges.left ? ' fadeLeft' : ''}${edges.right ? ' fadeRight' : ''}`}>
        {/* the arrows keep focus in the search box, so scrolling through matches doesn't close it */}
        <button type="button" className="listChipArrow left" tabIndex={-1} aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={() => scrollByPage(-1)}>‹</button>
        <div className="listChipTrack" ref={trackRef} onScroll={updateEdges}>
          { !query && chip('', allLabel) }
          { shownLists.map((list) => chip(list.name, list.name, list.pending ? ' pending' : (list.open ? '' : ' inactive'), showCounts ? list.open : null)) }
        </div>
        <button type="button" className="listChipArrow right" tabIndex={-1} aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={() => scrollByPage(1)}>›</button>
      </div>
    </div>
  );
};
