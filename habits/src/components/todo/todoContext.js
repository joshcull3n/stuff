import React, { useState, useContext, useEffect } from 'react';
import { Context } from '../../Context.js'
import { fetchRemoteTodosForUser, updateTodo } from './todoRequests.js';
import { sameList } from './lists.js';

export const TodoContext = React.createContext();

export const TodoProvider = ({ children }) => {  
  const { loggedInUser } = useContext(Context); // Get loggedInUser from Context

  const [todos, setTodos] = useState([]);
  // default sorting is by due date, then by created date
  const [ordering, setOrdering] = useState('default');
  const [filteredTodos, setFilteredTodos] = useState([]);
  const [showFilterInput, setShowFilterInput] = useState(null);
  const [filterString, setFilterString] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [categoryFilterEnabled, setCategoryFilterEnabled] = useState(false);
  const [categorySelected, setCategorySelected] = useState('');
  const [expandedTodoId, setExpandedTodoId] = useState(null); // todo whose details panel is open
  const [laterExpanded, setLaterExpanded] = useState(false);
  const [archivedExpanded, setArchivedExpanded] = useState(false);
  const [doneExpanded, setDoneExpanded] = useState(false);

  // function checkPinTimes(todos) {
  //   const today = new Date();
  //   const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    
  //   const updTodos = todos.map((todo) => {
  //     if (todo.snooze_date) {
  //       if (new Date(todo.snooze_date) < startOfToday) {
  //         const updatedTodo = {
  //           ...todo,
  //           snooze_date: null,
  //           status: 'incomplete'
  //         }
  //         updateTodo(updatedTodo)
  //         return updatedTodo;
  //       }
  //     }
  //     return todo;
  //   })
  //   return updTodos;
  // }

  useEffect(() => {
    if (loggedInUser) {
      fetchRemoteTodosForUser(loggedInUser).then(resp => {
        if (resp)
          setTodos(resp);
      });
    }
  }, [loggedInUser]);

  // completed repeating todos go back on the list ("do soon") once their next window starts.
  // checked whenever the list changes and every minute, so an open tab picks it up at midnight.
  useEffect(() => {
    function bringBackRepeatingTodos() {
      const now = Date.now();
      let changed = false;
      todos.forEach((todo) => {
        if (todo.status === 'complete' && todo.repeat && todo.reappear_date && todo.reappear_date <= now) {
          // updated in place, like the rest of the todo code, so the filtered list sees it too
          Object.assign(todo, { status: 'snoozed', snooze_date: now, completed_date: null, reappear_date: null, updated_date: now });
          updateTodo(todo);
          changed = true;
        }
      });
      if (changed) {
        setTodos((current) => [...current]);
        setFilteredTodos((current) => [...current]);
      }
    }
    bringBackRepeatingTodos();
    const intervalId = setInterval(bringBackRepeatingTodos, 60 * 1000);
    return () => clearInterval(intervalId);
  }, [todos]);

  useEffect(() => {
    setFilterString('');
    if (showFilterInput) { document.getElementById("filterInput").focus(); }
  }, [showFilterInput])

  useEffect(() => {
    if (filterString) {
      setLaterExpanded(true)
      setArchivedExpanded(true)
      setDoneExpanded(true)
    } else {
      setLaterExpanded(false)
      setArchivedExpanded(false)
      setDoneExpanded(false)
    }
  }, [filterString])

  useEffect(() => {
    if (!categoryFilterEnabled) {
      setFilterString('');
      setTodos(todos);
      setFilteredTodos(todos);
      setNewCategory('');
      setArchivedExpanded(false);
    }
    else {
      let openTodos = filteredTodos.filter((todo) => todo.status === 'incomplete' )
      let archivedTodos = filteredTodos.filter((todo) => todo.status === 'archived' )

      if (!openTodos.length && archivedTodos.length)
        setArchivedExpanded(true)
      else
        setArchivedExpanded(false)
    }
  }, [categoryFilterEnabled])

  // show one list's todos, or every todo when name is empty.
  // new todos default to the list being viewed.
  function selectList(name) {
    setShowFilterInput(false);
    if (!name) {
      setCategoryFilterEnabled(false);
      setCategorySelected('');
      setNewCategory('');
      setFilteredTodos(todos);
      return;
    }
    setCategorySelected(name);
    setNewCategory(name);
    setCategoryFilterEnabled(true);
    setFilteredTodos(todos.filter((todo) => sameList(todo.category, name)));
  }

  return (
    <TodoContext.Provider value={{
      selectList,
      todos, setTodos,
      filteredTodos, setFilteredTodos,
      showFilterInput, setShowFilterInput,
      filterString, setFilterString,
      ordering, setOrdering,
      newCategory, setNewCategory,
      categoryFilterEnabled, setCategoryFilterEnabled,
      expandedTodoId, setExpandedTodoId,
      categorySelected, setCategorySelected,
      loggedInUser,
      laterExpanded, setLaterExpanded,
      archivedExpanded, setArchivedExpanded,
      doneExpanded, setDoneExpanded,
    }}>
      { children }
    </TodoContext.Provider>
  );
};