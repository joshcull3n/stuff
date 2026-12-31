import { useContext, useState, useRef, useEffect, useMemo } from 'react'
import { Context } from '../../Context.js'
import { TodoContext } from './todoContext.js'
import { postNewTodo, deleteTodoReq, updateTodo } from './todoRequests.js';
import { RepeatPicker, describeRepeat, formatDay, formatDayTime, newRepeat, nextReappearDate } from './repeat.js';
import { ListChips, getLists, sameList } from './lists.js';

/* DB SCHEMA
const testTask4 = {
  '_id'            : ObjectId('...'),
  'title'          : '...', // required
  'status'         : {'incomplete' || 'complete' || 'archived' || 'snoozed'}, // required
  'description'    : '...',
  'category'       : '...',
  'due'            : 1739399691566, // milliseconds
  'completed_date' : 1731386491666, // milliseconds
  'username'       : '...', // required
  'created_date'   : 1731386491566, // milliseconds, required
  'updated_date'   : 1731386491566, // milliseconds, required
  'snooze_date'    : null,
  'order'          : 12,
  '__v'            : 1 // version
}
 */

// helper functions
function getDueDateString(dueMillis=null) {
  if (dueMillis === null)
    return ''
    // return 'someday'
  const now = new Date();
  const duedate = new Date(dueMillis);
  const difference = Math.ceil((duedate - now) / (1000 * 60 * 60 * 24))
  if (difference < 0) {
    return 'overdue'
  } else if (difference === 0) {
    return 'due today'
  } else if (difference > 365) {
    let diffYear = Math.ceil(difference / 365)
    return `${diffYear} years left`
  }
  else if (difference === 1) {
    return 'tomorrow';
  }
  else {
    return `${difference} days left`
  }
}

function getDoneDateString(doneMillis=null) {
  if (doneMillis === null)
    return ''
  const now = new Date();
  const doneDate = new Date(doneMillis);
  const oneDay = 1000 * 60 * 60 * 24;
  const daysAgo = Math.floor((now.setHours(0,0,0,0) - doneDate.setHours(0,0,0,0)) / oneDay);
  if (daysAgo === 0)
    return 'completed today'
  else if (daysAgo === 1)
    return 'completed yday'
  else if (daysAgo < 7)
    return `${daysAgo} days ago`
  else {
    let date = doneDate.toLocaleDateString( 'en-US', 
      { year: '2-digit', month: 'short', day: 'numeric' }
    )
    return date.toLowerCase()
  }
}

// due dates take precedent. when no due date, fallback to updated date.
function sortTodos(todosToSort, order='default', ignore_duedate=false) {
  return [...todosToSort].toSorted((a, b) => {
    const duedateA = a.due_date || Infinity;
    const duedateB = b.due_date || Infinity;

    if (!ignore_duedate && (duedateA !== duedateB))
      return duedateA - duedateB; // lowest due date first (soonest)
    
    const updatedA = a.updated_date || 0;
    const updatedB = b.updated_date || 0;

    if (order === 'desc')
      return updatedB - updatedA // last updated_date at top
    return updatedA - updatedB   // (default) first updated_date at top
  });
}

function getFilteredTodos(array, categorySelected, filterString) {
  return array.filter((todo) => {
    let categorySelectedStr = categorySelected ? categorySelected.toLowerCase() : null;
    if (categorySelectedStr) {
      return sameList(todo.category, categorySelected)
    }
    else if (filterString) {
      return (todo.title.toLowerCase().includes(filterString) || todo.category && todo.category.toLowerCase().includes(filterString))
    }
    else {
      return null
    }
  })
}

// sub-components
const BaseButtonElement = ({text, type, onclick}) => {
  const buttonTypes = {
    fin: { 
      className: "checkboxContainer", 
      content: <input type="checkbox" /> 
    }, 
    finDone: { 
      className: "checkboxContainer", 
      content: <input type="checkbox" checked="true"/>
    },
    pin: { 
      className: "todoButton", 
      imgId: "pinButton", 
      alt: "pin" 
    },
    unpin: {
      className: "todoButton", 
      imgId: "unpinButton", 
      alt: "unpin" 
    },
    arc: { 
      className: "todoButton", 
      imgId: "archiveButton", 
      alt: "archive" 
    },
    unarc: { 
      className: "todoButton", 
      imgId: "unarchiveButton", 
      alt: "archive" 
    },
    filter: {
      className: "todoButton",
      imgId: "filterButton",
      alt: "filter"
    },
    category: {
      className: "categoryButton todoCell todoLabel",
      content: text
    },
    edit: {
      className: "todoButton",
      imgId: "editButton",
      alt: "edit"
    }
  };
  const buttonConfig = buttonTypes[type];

  if (buttonConfig) {
    return (
      <div className={buttonConfig.className} onClick={onclick}>
        { buttonConfig.content || (<img id={buttonConfig.imgId} alt={buttonConfig.alt} />) }
      </div>
    )
  }

  return ( <div className="todoBtn">{text}</div>)
}

// matches http(s) urls and bare www. addresses inside free text
const URL_IN_TEXT = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;

// turn a matched url into a safe http(s) href, or null if it isn't a valid web link
function toHref(match) {
  try {
    const url = new URL(/^www\./i.test(match) ? `https://${match}` : match);
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : null;
  } catch {
    return null;
  }
}

// render text with any valid urls in it as clickable links
function linkify(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(URL_IN_TEXT)) {
    // leave trailing punctuation like "see example.com." or "(www.x.com)" out of the link
    const raw = m[0].replace(/[.,;:!?'")\]]+$/, '');
    const href = toHref(raw);
    if (!href)
      continue;
    if (m.index > last)
      parts.push(text.slice(last, m.index));
    parts.push(
      <a key={m.index} className="todoDetailsLink" href={href} target="_blank" rel="noopener noreferrer">{raw}</a>
    );
    last = m.index + raw.length;
  }
  if (last < text.length)
    parts.push(text.slice(last));
  return parts;
}

// while `active`, a click anywhere outside the editor (elements marked data-todo-editor,
// i.e. the text field and its save/cancel buttons) calls onAway. clicks whose press started
// inside the editor (e.g. selecting text and releasing outside) are ignored, and it listens for
// taps rather than touches so scrolling on a phone doesn't save.
// onAway runs just after the click has been handled: saving first would re-render the list and
// swap out the clicked element (TodoRow's buttons are inline components), swallowing the click.
function useClickAway(active, onAway) {
  const onAwayRef = useRef(onAway);
  onAwayRef.current = onAway;

  useEffect(() => {
    if (!active)
      return;
    let pressStartedInside = false;
    const isInside = (target) => target instanceof Element && target.closest('[data-todo-editor]');
    const handlePointerDown = (e) => { pressStartedInside = Boolean(isInside(e.target)); };
    const handleClick = (e) => {
      if (!pressStartedInside && !isInside(e.target)) {
        const save = onAwayRef.current; // the version holding the current draft
        setTimeout(save, 0);
      }
      pressStartedInside = false;
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('click', handleClick, true);
    };
  }, [active]);
}

// expanded panel shown under a todo row when its title is clicked.
// defined at the top level (not inside TodoRow) so its inputs keep focus across re-renders.
// the title itself is edited in place in the row (see TodoRow); this panel only shows its save/cancel buttons
const TodoDetails = ({ todo, editingTitle, onEditTitle, onSaveTitleEdit, onCancelTitleEdit, onSaveDescription, onTogglePriority, onSetRepeat, onDuplicate, onDelete }) => {
  const [editingDetails, setEditingDetails] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [showRepeatPicker, setShowRepeatPicker] = useState(false);
  // the repeat button doubles as the label for the current schedule
  const repeatLabel = todo.repeat
    ? `↻ ${describeRepeat(todo.repeat)}${todo.status === 'complete' && todo.reappear_date ? ` · back ${formatDay(todo.reappear_date)}` : ''}`
    : 'repeat';
  const [showLog, setShowLog] = useState(false);
  const completionLog = todo.completion_log || [];
  const detailsRef = useRef(null);

  // grow the description box with its content
  useEffect(() => {
    const el = detailsRef.current;
    if (editingDetails && el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [editingDetails, draft]);

  // put the cursor at the end of an existing description when it opens
  useEffect(() => {
    const el = detailsRef.current;
    if (editingDetails && el)
      el.setSelectionRange(el.value.length, el.value.length);
  }, [editingDetails]);

  useClickAway(editingDetails, saveDetails);

  function startDetailsEdit() {
    setConfirmingDelete(false);
    onCancelTitleEdit();
    setDraft(todo.description || '');
    setEditingDetails(true);
  }

  function saveDetails() {
    const description = draft.trim();
    if (description !== (todo.description || ''))
      onSaveDescription(description);
    setEditingDetails(false);
  }

  function handleDetailsKeyDown(e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      saveDetails();
    }
    else if (e.key === 'Escape')
      setEditingDetails(false);
  }

  function startTitleEdit() {
    setEditingDetails(false);
    setConfirmingDelete(false);
    onEditTitle();
  }

  function handleDeleteClick() {
    if (confirmingDelete)
      onDelete();
    else {
      setEditingDetails(false);
      setConfirmingDelete(true);
    }
  }

  const actionClass = (active, extra = '') => `todoAction${active ? ' selected' : ''}${extra}`;

  const timesCompleted = `completed ${completionLog.length} ${completionLog.length === 1 ? 'time' : 'times'}`;

  return (
    <div className="todoDetails fadeIn">
      { editingDetails
        ? (
          <textarea
            ref={detailsRef}
            data-todo-editor
            className="todoDetailsInput todoDescriptionInput"
            autoFocus
            rows={2}
            value={draft}
            placeholder="add details..."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleDetailsKeyDown}
          />
        )
        : todo.description && (
          <div className="todoDescription" onDoubleClick={startDetailsEdit}>{linkify(todo.description)}</div>
        ) }
      { showLog && completionLog.length > 0 && (
        <div className="todoLog">
          <div className="todoLogSummary">{timesCompleted}</div>
          {[...completionLog].reverse().map((ms, i) => <div key={`${ms}-${i}`}>{formatDayTime(ms)}</div>)}
        </div>
      ) }
      { (editingDetails || editingTitle)
        ? (
          <div className="todoEditButtons" data-todo-editor>
            <button type="button" className="todoEditButton primary" onClick={editingTitle ? onSaveTitleEdit : saveDetails}>save</button>
            <button type="button" className="todoEditButton" onClick={editingTitle ? onCancelTitleEdit : () => setEditingDetails(false)}>cancel</button>
          </div>
        )
        : showRepeatPicker
        ? (
          <RepeatPicker
            value={todo.repeat}
            onCancel={() => setShowRepeatPicker(false)}
            onSave={(choice) => { onSetRepeat(choice); setShowRepeatPicker(false); }}
          />
        )
        : (
          <div className="todoDetailsActions">
            <span className={actionClass(false)} onClick={startTitleEdit}>edit title</span>
            <span className={actionClass(false)} onClick={startDetailsEdit}>{todo.description ? 'edit details' : 'add details'}</span>
            <span className={actionClass(false)} onClick={onTogglePriority}>{todo.priority ? 'remove priority' : 'priority'}</span>
            <span className={actionClass(Boolean(todo.repeat))} onClick={() => setShowRepeatPicker(true)}>{repeatLabel}</span>
            { completionLog.length > 0 && <span className={actionClass(showLog)} onClick={() => setShowLog(!showLog)}>history</span> }
            <span className={actionClass(false)} onClick={onDuplicate}>duplicate</span>
            <span className={actionClass(confirmingDelete, ' danger')} onClick={handleDeleteClick}>{confirmingDelete ? 'really delete?' : 'delete'}</span>
          </div>
        ) }
    </div>
  );
}

const TodoRow = ({todo, showPinBtn, showArchiveBtn, done, showDueDate=true, showDoneDate=false, isPinned=false}) => {
  const { mobile } = useContext(Context);
  const { todos, setTodos, loggedInUser,
    filterString,
    filteredTodos, setFilteredTodos,
    categorySelected,
    setLaterExpanded,
    expandedTodoId, setExpandedTodoId,
    selectList
  } = useContext(TodoContext);
  const expanded = expandedTodoId === todo._id;
  const [titleDraft, setTitleDraft] = useState(null); // non-null while the title is being edited in place
  const titleInputRef = useRef(null);
  const editingTitle = expanded && titleDraft !== null;

  // closing the row abandons an unsaved title edit
  useEffect(() => {
    if (!expanded)
      setTitleDraft(null);
  }, [expanded]);

  // grow the title field with its content
  useEffect(() => {
    const el = titleInputRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [titleDraft]);

  // put the cursor at the end of the title when editing starts
  useEffect(() => {
    const el = titleInputRef.current;
    if (editingTitle && el)
      el.setSelectionRange(el.value.length, el.value.length);
  }, [editingTitle]);

  const DueDate = () => <div className="todoCell todoLabel dueDate">{getDueDateString(todo.due_date)}</div>
  const DoneDate = () => <div className="todoCell todoLabel doneDate">{getDoneDateString(todo.completed_date)}</div>
  const CompleteBtn = () => <BaseButtonElement text="fin" type={(done && "finDone") || "fin"} onclick={() => changeStatus(todo, 'complete', 'incomplete')}/>
  const PinBtn = () => <BaseButtonElement text="pin" type="pin" onclick={() => changeStatus(todo, 'snoozed', 'incomplete')}/>
  const UnpinBtn = () => <BaseButtonElement text="unpin" type="unpin" onclick={() => changeStatus(todo, 'snoozed', 'incomplete')}/>
  const ArchiveBtn = () => <BaseButtonElement text="arc" type="arc" onclick={() => changeStatus(todo, 'archived')}/> 
  const UnarchiveBtn = () => <BaseButtonElement text="unarc" type="unarc" onclick={() => changeStatus(todo, 'incomplete')}/> 
  const CategoryBtn = () => <BaseButtonElement text={todo.category} type="category" onclick={() => handleCategoryBtnClick(todo.category)}/>

  // updates the todo in place (like changeStatus does) so that handlers still holding the
  // previous todos array, e.g. a checkbox click that also triggered a click-away save, see the change
  function updateFields(fields) {
    Object.assign(todo, fields, { updated_date: Date.now() });
    setTodos([...todos]);
    setFilteredTodos([...filteredTodos]);
    updateTodo(todo);
  }

  useClickAway(editingTitle, saveTitleEdit);

  function saveTitleEdit() {
    const title = (titleDraft || '').trim();
    if (title && title !== todo.title)
      updateFields({ title });
    setTitleDraft(null);
  }

  function handleTitleKeyDown(e) {
    if (e.key === 'Enter') {
      e.preventDefault(); // titles are single-line
      saveTitleEdit();
    }
    else if (e.key === 'Escape')
      setTitleDraft(null);
  }

  function deleteTodo() {
    const newTodos = todos.filter(t => t._id !== todo._id);
    setExpandedTodoId(null);
    setTodos(newTodos);
    setFilteredTodos(getFilteredTodos(newTodos, categorySelected, filterString));
    deleteTodoReq(todo._id);
  }

  async function duplicateTodo() {
    const now = Date.now();
    // duplicating a finished task means doing it again, so the copy starts open
    const status = todo.status === 'complete' ? 'incomplete' : todo.status;
    const copy = {
      title: todo.title,
      status: status,
      description: todo.description ?? null,
      due: todo.due_date ?? null,
      category: todo.category ?? null,
      priority: Boolean(todo.priority),
      repeat: todo.repeat ? newRepeat(todo.repeat.every, todo.repeat.unit) : null,
      completed_date: null,
      username: loggedInUser,
      created_date: now,
      updated_date: now,
      order: todos.length + 1,
      snooze_date: status === 'snoozed' ? now : null
    };
    const created = await postNewTodo(loggedInUser, copy);
    const newTodos = [...todos, created];
    setTodos(newTodos);
    setFilteredTodos(getFilteredTodos(newTodos, categorySelected, filterString));
    if (status === 'incomplete')
      setLaterExpanded(true);
    setExpandedTodoId(null);
  }

  // if task status is already status, use altStatus
  function changeStatus(todoToUpdate, status, altStatus) {
    let changeStatus = status;
    if (todoToUpdate.status === status)
      changeStatus = altStatus;
    const newTodos = todos.map(todo => {
      if (todo._id === todoToUpdate._id) {
        todo.updated_date = Date.now();
        todo.snooze_date = null;
        if (changeStatus === 'incomplete') {
          // unticking a completed todo takes that completion back out of its log
          if (todo.status === 'complete' && todo.completed_date && todo.completion_log) {
            const i = todo.completion_log.lastIndexOf(todo.completed_date);
            if (i !== -1)
              todo.completion_log = todo.completion_log.filter((_, j) => j !== i);
          }
          todo.completed_date = null;
          todo.reappear_date = null;
        }
        else if (changeStatus === 'complete') {
          const now = Date.now();
          todo.completed_date = now;
          todo.completion_log = [...(todo.completion_log || []), now];
          todo.reappear_date = todo.repeat ? nextReappearDate(todo.repeat, now) : null;
        }
        else if (changeStatus === 'snoozed') {
          setLaterExpanded(true);
          todo.snooze_date = Date.now();
        }
        todo.status = changeStatus
        Object.assign(todoToUpdate, todo);
      };
      return todo;
    });
    updateTodo(todoToUpdate);
    setTodos(newTodos);
  }

  function setRepeat(choice) {
    const repeat = choice ? newRepeat(choice.every, choice.unit) : null;
    // a todo that's already done gets its come-back date from the new schedule
    const reappear_date = (repeat && todo.status === 'complete' && todo.completed_date)
      ? nextReappearDate(repeat, todo.completed_date)
      : null;
    updateFields({ repeat, reappear_date });
  }

  function handleCategoryBtnClick(category) {
    selectList(category);
  }

  const titleClass = `${(done && "todoCell doneTitle") || "todoCell"} todoTitle${expanded ? ' isOpen' : ''}`;

  return (
    <div className={`todoRowContainer${expanded ? ' isOpen' : ''}${todo.priority ? ' priority' : ''}`}>
      <div className='todoRow'>
        <CompleteBtn />
        { editingTitle
          ? (
            <textarea
              ref={titleInputRef}
              data-todo-editor
              className={`${titleClass} todoTitleInput`}
              autoFocus
              rows={1}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value.replace(/\n/g, ' '))}
              onKeyDown={handleTitleKeyDown}
            />
          )
          : (
            <div className={titleClass} onClick={() => setExpandedTodoId(expanded ? null : todo._id)}>
              {todo.title}
              { todo.repeat && <span className="todoRepeatMark" title={`repeats ${describeRepeat(todo.repeat)}`}>↻</span> }
            </div>
          ) }
        { (mobile !== true && showDueDate && <DueDate />) || <div></div> }
        { (mobile !== true && showDoneDate && <DoneDate />) || <div></div>}
        { (mobile !== true && todo.category && <span><CategoryBtn /></span>) || <div></div> }
        { showPinBtn === true && ( isPinned && <UnpinBtn /> || <PinBtn /> ) || <div></div>}
        { (mobile !== true && showArchiveBtn === true && <ArchiveBtn />) || (showArchiveBtn === false && <UnarchiveBtn />) }
      </div>
      { expanded && (
        <TodoDetails
          todo={todo}
          editingTitle={editingTitle}
          onEditTitle={() => setTitleDraft(todo.title)}
          onSaveTitleEdit={saveTitleEdit}
          onCancelTitleEdit={() => setTitleDraft(null)}
          onSaveDescription={(description) => updateFields({ description })}
          onTogglePriority={() => updateFields({ priority: !todo.priority })}
          onSetRepeat={setRepeat}
          onDuplicate={duplicateTodo}
          onDelete={deleteTodo}
        />
      ) }
    </div>
  )
}

const StatsRow = ({open, snoozed, done, archived}) => {
  const total = open + snoozed + done + archived;
  return (
    <div>
      <div className="statsRow">
        <div className="statsCell">{open} opened</div>
        <div className="statsCell">{snoozed} snoozed</div>
        <div className="statsCell">{archived} archived</div>
      </div>
      <div className="statsRow">
        <div className="statsCell">{done} completed</div>
        <div className="statsCell">{total} total</div>
      </div>
    </div>
  )
}

const TodoInput = () => {
  const { 
    todos, setTodos, 
    loggedInUser, 
    categorySelected, 
    setFilteredTodos,
    filterString,
    setLaterExpanded,
    setArchivedExpanded
  } = useContext(TodoContext);
  const [newTodoText, setNewTodoText] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [showNewDescription, setShowNewDescription] = useState(false);
  const [newDescription, setNewDescription] = useState('');
  const [newPriority, setNewPriority] = useState(false);
  const [newRepeatChoice, setNewRepeatChoice] = useState(null); // { every, unit } or null
  const [showRepeatPicker, setShowRepeatPicker] = useState(false);
  // the options row shows once you start typing, and stays while any option is in use
  const showOptions = Boolean(newTodoText) || showNewDescription || newPriority || Boolean(newRepeatChoice);
  const inputRef = useRef(null);
  const descriptionRef = useRef(null);

  // grow the details box with its content
  useEffect(() => {
    const el = descriptionRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [showNewDescription, newDescription]);

  function toggleNewDescription() {
    const opening = !showNewDescription;
    setShowNewDescription(opening);
    if (opening)
      setTimeout(() => descriptionRef.current?.focus(), 0);
    else
      inputRef.current?.focus();
  }

  function closeRepeatPicker() {
    setShowRepeatPicker(false);
    inputRef.current?.focus();
  }

  const handleNewDescriptionKeyDown = async (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      await inputTodo();
    }
  }

  const INPUT_STATUS = Object.freeze({
    later: 'incomplete',
    soon: 'snoozed', // this is confusingly named snoozed bc I was lazy and didn't want to change the backend
    archived: 'archived'
  })

  const handleTodoInputChange = (e) => { setNewTodoText(e.target.value); }
  // const handleTodoDueDateSelectionChange = (e) => { setNewDueDate(e.target.value) }

  const handleTodoInputEnter = async (e) => {
    if (e.key === 'Enter') {
      let status = INPUT_STATUS.soon
      if (e.metaKey && !e.shiftKey)
        status = INPUT_STATUS.later
      if (e.shiftKey && !e.metaKey)
        status = INPUT_STATUS.archived

      await inputTodo(status);
    }
  }

  const handleTodoInputBtnClick = async (e) => {
    await inputTodo();
  }

  async function inputTodo(status=INPUT_STATUS.soon) {
    if (newTodoText.trim()) {
      const dueDate = new Date(newDueDate).getTime();
      const newTodo = {
        id: todos.length + 1,
        title: newTodoText,
        status: status,
        description: newDescription.trim() || null,
        priority: newPriority,
        repeat: newRepeatChoice ? newRepeat(newRepeatChoice.every, newRepeatChoice.unit) : null,
        due: dueDate || null,
        category: categorySelected || null, // new todos go into the list being viewed
        completed_date: null,
        username: loggedInUser,
        created_date: Date.now(),
        updated_date: Date.now(),
        order: todos.length + 1,
        snooze_date: null
      };
      const tempArray = [...todos];
      const newTodoResp = await postNewTodo(loggedInUser, newTodo);
      tempArray.push(newTodoResp);
      setTodos(tempArray);
      setNewTodoText('');
      setNewDueDate('');
      setNewDescription('');
      setShowNewDescription(false);
      setNewPriority(false);
      setNewRepeatChoice(null);
      setFilteredTodos(getFilteredTodos(tempArray, categorySelected, filterString));
      if (status === INPUT_STATUS.later)
        setLaterExpanded(true)
      if (status === INPUT_STATUS.archived)
        setArchivedExpanded(true)

      inputRef.current?.focus();
    }
  }

  return (
    <div>
    <div id="todoInput">
      <input style={{'width':'100%', 'padding':'0 10px', 'margin':'1px 0' }} 
        id='newTodoInput'
        placeholder='add a todo...'
        value={newTodoText}
        ref={inputRef}
        onKeyDown={handleTodoInputEnter}
        onChange={handleTodoInputChange} 
      />
      <div style={{'display':'flex','justifyContent':'center', 'paddingBottom':'1px', 'marginTop':'1px' }}>
        {/* <input type='date' className='dateSelector' value={newDueDate}
          onChange={handleTodoDueDateSelectionChange} onKeyDown={handleTodoInputEnter} 
        /> */}
        <div id='inputBtn' onClick={handleTodoInputBtnClick}>+</div>
      </div>
    </div>
    { showOptions && showRepeatPicker && (
      <div className="newTodoOptions">
        <RepeatPicker
          value={newRepeatChoice}
          onCancel={closeRepeatPicker}
          onSave={(choice) => { setNewRepeatChoice(choice); closeRepeatPicker(); }}
        />
      </div>
    ) }
    { showOptions && !showRepeatPicker && (
      <div className="newTodoOptions fadeIn">
        <span className={`todoAction${showNewDescription ? ' selected' : ''}`} onClick={toggleNewDescription}>
          {showNewDescription ? 'hide details' : 'add details'}
        </span>
        <span className={`todoAction${newRepeatChoice ? ' selected' : ''}`} onClick={() => setShowRepeatPicker(true)}>
          {newRepeatChoice ? `↻ ${describeRepeat(newRepeatChoice)}` : 'repeat'}
        </span>
        <span
          className={`todoAction priorityToggle${newPriority ? ' selected on' : ''}`}
          role="checkbox"
          aria-checked={newPriority}
          onClick={() => { setNewPriority(!newPriority); inputRef.current?.focus(); }}
        >
          priority
        </span>
      </div>
    ) }
    { showNewDescription && (
      <textarea
        ref={descriptionRef}
        id="newDescriptionInput"
        rows={2}
        placeholder="add details..."
        value={newDescription}
        onChange={(e) => setNewDescription(e.target.value)}
        onKeyDown={handleNewDescriptionKeyDown}
      />
    ) }
    </div>
  )
}

const PanelTitle = ({title, count, expanded=false}) => {
  const { 
    laterExpanded, setLaterExpanded, 
    archivedExpanded, setArchivedExpanded,
    doneExpanded, setDoneExpanded,
    todos
  } = useContext(TodoContext);

  const HandleCollapseClick = (e, title) => {
    if (title === 'do later')
      setLaterExpanded(!laterExpanded);
    else if (title === 'done')
      setDoneExpanded(!doneExpanded);
    else if (title === 'archived')
      setArchivedExpanded(!archivedExpanded);
  }

  const RegularTitle = () => <span>{title}</span>
  const CollapsedTitle = () => <span><img id={`${title}header`} className="collapse"/>{title}</span>
  const ExpandedTitle = () => <span><img id={`${title}header`} className="expanded"/>{title}</span>
  const CollapsedTitleSmall = () => <span><img id={`${title}header`} className="collapseSmall"/>{title}</span>
  const ExpandedTitleSmall = () => <span><img id={`${title}header`} className="expandedSmall"/>{title}</span>

  if (count || count === 0) {
    if (title === 'todo' || title === 'do soon')
      return <div className='panelTitle unclickable' style={{'padding': '3.5px 0 0 10px' }}><RegularTitle /><span>{count}</span></div>
    else if (title === 'later')
      return ( <div className='panelTitle clickable' onClick={(e) => HandleCollapseClick(e, title)}>{ expanded ? <ExpandedTitleSmall /> : <CollapsedTitleSmall /> }<span>{count}</span></div> )  
    return ( <div className='panelTitle clickable' onClick={(e) => HandleCollapseClick(e, title)}>{ expanded ? <ExpandedTitle /> : <CollapsedTitle /> }<span>{count}</span></div> )
  }
  else
    return ( <div className='panelTitle'>{ expanded ? <ExpandedTitle /> : <CollapsedTitle /> }</div> )
}

const FilterInput = () => {
  const { 
    todos, 
    showFilterInput, setShowFilterInput,
    filterString, setFilterString, 
    setFilteredTodos,
    categorySelected, setCategorySelected
  } = useContext(TodoContext);

  useEffect(() => { if (!categorySelected) { filterTodoList(filterString); }}, [filterString])

  const handleFilterChange = (e) => { 
    setCategorySelected('');
    setFilterString(e.target.value);
  }

  const handleFilterKeyDown = (e) => {
    if (e.code === 'Escape') {
      setShowFilterInput(false);
    }
  }

  function filterTodoList(filterString) {
    setFilteredTodos(
      todos.filter((todo) => {
        return (todo.title.toLowerCase().includes(filterString) || (todo.category && todo.category.toLowerCase().includes(filterString)))
      })
    );
  };

  return ( 
    <input 
      className={`filterInput ${showFilterInput ? '' : 'hidden disabled'}`}
      type='text'
      placeholder='filter' 
      onChange={handleFilterChange}
      value={filterString}
      onKeyDown={handleFilterKeyDown}
      id="filterInput"
      />
  )
}

// filter overall todos by given status and search query, and sort them
function filterAndSort(todos, filteredTodos, filterString, status, ordering, ignore_duedate=false, categorySelected='') {
  // with no filter and no list chosen, show everything. a chosen list that's still empty shows nothing.
  const source = (!filteredTodos.length && !filterString.length && !categorySelected) ? todos : filteredTodos;
  const sorted = sortTodos(source.filter((todo) => todo.status === status), ordering, ignore_duedate);
  // priority todos go to the top of every open list (the done list stays newest-first)
  if (status === 'complete')
    return sorted;
  return [...sorted.filter((todo) => todo.priority), ...sorted.filter((todo) => !todo.priority)];
}

// main components
const TodoList = () => {
  const { todos, setTodos, ordering, 
    showFilterInput, setShowFilterInput,
    filteredTodos, setFilteredTodos,
    filterString, setFilterString,
    setNewCategory, laterExpanded,
    categorySelected, selectList
  } = useContext(TodoContext);
  // a list you've just made has no todos yet, so it isn't in getLists until the first one is added;
  // it sits at the front until then
  const lists = useMemo(() => {
    const found = getLists(todos);
    if (categorySelected && !found.some((list) => sameList(list.name, categorySelected)))
      return [{ name: categorySelected, open: 0, lastUpdated: Infinity, pending: true }, ...found];
    return found;
  }, [todos, categorySelected]);

  const openTodos = filterAndSort(todos, filteredTodos, filterString, 'incomplete', ordering, false, categorySelected);
  const pinnedTodos = filterAndSort(todos, filteredTodos, filterString, 'snoozed', ordering, false, categorySelected);
  const openCount = openTodos.length;

  function switchShowFilterInput() {
    setShowFilterInput(!showFilterInput);
    if (showFilterInput) {
      setFilterString('');
      setTodos(todos);
      setFilteredTodos(todos);
      setNewCategory('');
    }
  }

  const FilterButton = () => {
    return ( <BaseButtonElement text="filter" type="filter" onclick={() => switchShowFilterInput()}/> )
  }

  return (
    <div>
      <div className='onTop'>
        <div id='inputContainer' className='todoListContainer fadeIn'>
          <TodoInput />
        </div>
      </div>
      <div className='todoListContainer fadeIn'>
        {/* tapping the list you're on again goes back to everything */}
        <ListChips
          lists={lists}
          value={categorySelected}
          onSelect={(name, { fromSearch } = {}) => selectList(!fromSearch && sameList(name, categorySelected) ? '' : name)}
          onNewList={(name) => {
            selectList(lists.find((list) => sameList(list.name, name))?.name || name);
            // a list only exists once it has a todo, so go straight to adding the first one
            setTimeout(() => document.getElementById('newTodoInput')?.focus(), 0);
          }}
        />
        <div className='todoListHeader'>
          <PanelTitle title='todo' count={openCount + pinnedTodos.length} />
          {(openTodos.length >= 0 || filterString) && <><FilterButton /><FilterInput />{openTodos.length <= 0 && pinnedTodos.length <= 0 && !showFilterInput && <span className='noTasks'>• nothing to do...</span>}</>}
        </div>
        { pinnedTodos.length > 0 && (
          <div className='todoGrid' style={{ padding: '5px 0' }}>
            <div className=''> 
              <div style={{fontSize:'x-small'}}><PanelTitle title='do soon' count={pinnedTodos.length}/></div>
                { true && pinnedTodos.length > 0 ? pinnedTodos.map((todo, index) => (
                  <TodoRow todo={todo} showPinBtn={true} showArchiveBtn={true} key={todo._id} isPinned={true} />
                )) : <></> }
              </div>
          </div>
        )}
        <div className='todoGrid'>
            { openTodos.length > 0 && pinnedTodos.length > 0 && <div style={{fontSize:'x-small'}}><PanelTitle title='do later' count={openTodos.length} expanded={laterExpanded}/></div> }
            { laterExpanded || pinnedTodos.length <= 0 ? openTodos.map((todo, index) => (
                <TodoRow todo={todo} showPinBtn={true} showArchiveBtn={true} key={todo._id} />
              )) : <></> }
        </div>
      </div>
    </div>
  )
}

const DoneList = () => {
  const { todos, filteredTodos, filterString, doneExpanded, categorySelected } = useContext(TodoContext);
  const doneTodos = filterAndSort(todos, filteredTodos, filterString, 'complete', 'desc', true, categorySelected);
  let now = new Date();
  const todayDoneTodos = []
  doneTodos.forEach((todo, index) => {
    let done = new Date(todo.completed_date);
    if (done.toDateString() == now.toDateString())
      todayDoneTodos.push(todo);
  })

  return (
    <div className="todoListContainer fadedContainer fadeInHalf">
      <PanelTitle title='done' count={doneTodos.length} expanded={doneExpanded}/>
      <div className="todoGrid">
        { doneExpanded && doneTodos.length > 0 ? doneTodos.map((todo, index) => (
            <TodoRow todo={todo} showPinBtn={false} showDueDate={false} showDoneDate={true} done={true} key={todo._id} />
          )) : 
          <div>{todayDoneTodos.map((todo, index) => (
            <TodoRow todo={todo} showPinBtn={false} showDueDate={false} showDoneDate={true} done={true} key={todo._id} />
          ))}</div> }
      </div>
    </div>
  )
}

const ArchiveList = () => {
  const { todos, ordering, filteredTodos, filterString, archivedExpanded, categorySelected } = useContext(TodoContext);
  const archivedTodos = filterAndSort(todos, filteredTodos, filterString, 'archived', ordering, false, categorySelected);
  
  return (
    <div className="todoListContainer fadeIn">
      <PanelTitle title='archived' count={archivedTodos.length} expanded={archivedExpanded}/>
      <div className="todoGrid">
        {
          archivedExpanded && archivedTodos.length > 0 ? archivedTodos.map((todo, index) => (
            <TodoRow todo={todo} showPinBtn={false} showArchiveBtn={false} key={todo._id} />
          )) : <div className='todoRow' style={{'padding': '0px'}}></div>
        }
      </div>
    </div>
  )
}

const StatsPanel = (dateRange) => {
  const { todos } = useContext(TodoContext);
  const statCounts = todos.reduce((acc, todos) => {
    // TODO: filter by given date range
    acc[todos.status] = (acc[todos.status] || 0) + 1;
    return acc;
  }, {});
  
  return (
    <div className="todoListContainer" style={{'padding':'0px'}}>
      <div style={{'display':'flex', "justifyContent":"space-evenly", "fontSize": "0.8em"}}>
        this weeks stats
      </div>
      <StatsRow open={statCounts.incomplete}
        snoozed={statCounts.snoozed}
        done={statCounts.complete} 
        archived={statCounts.archived} />
    </div>
  )
}

export {TodoList, DoneList, ArchiveList, StatsPanel};
