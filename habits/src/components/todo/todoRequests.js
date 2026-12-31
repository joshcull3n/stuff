import { apiFetch } from '../../utils/api.js';

export async function fetchRemoteTodosForUser(username) {      
  return apiFetch(`/todos?username=${encodeURIComponent(username)}`)
    .then(resp => {
      if (!resp.ok)
        throw new Error('error fetching todos for user');
      return resp.json();
    })
    .catch(error => { throw error });
}

export async function postNewTodo(username, todo) {
  const bodyJson = {
    username: username,
    todo: todo
  }
  const options = {
    method: 'POST',
    headers: { 'Content-Type' : 'application/json' },
    body: JSON.stringify(bodyJson)
  }
  return apiFetch('/todos/', options)
    .then(resp => {
      if (!resp.ok)
        throw new Error('error adding todo');
      return resp.json();
    })
    .catch(error => { throw error });
}

export async function deleteTodoReq(todoId) {
  const bodyJson = { id: todoId }
  const options = {
    method: 'DELETE',
    headers: { 'Content-Type' : 'application/json' },
    body: JSON.stringify(bodyJson)
  }
  return apiFetch('/todos/', options)
    .then(resp => {
      if (!resp.ok)
        throw new Error('error deleting todo');
      return resp.json();
    })
    .catch(error => { throw error });
}

export async function updateTodo(todo) {
  const options = {
    method: 'PATCH',
    headers: { 'Content-Type' : 'application/json' },
    body: JSON.stringify(todo)
  }
  return apiFetch('/todos/', options)
    .then(resp => {
      if (!resp.ok)
        throw new Error('error updating todo');
      return resp.json();
    })
    .catch(error => { throw error });
}