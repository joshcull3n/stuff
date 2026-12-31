// START SERVER
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const saltRounds = 10;
const app = express();
const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Server is running on port ${port}`));

const cors = require('cors');
app.use(cors({ maxAge: 7200 }));
app.set('trust proxy', 1); // heroku's router sits in front, so req.ip comes from X-Forwarded-For

const { rateLimit } = require('express-rate-limit');
const tooManyAttempts = { message: 'Too many attempts, try again later' };
const loginLimitByIp = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: tooManyAttempts
});
const loginLimitByUsername = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `user:${String(req.body?.username ?? '')}`,
  message: tooManyAttempts
});
const signupLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  message: tooManyAttempts
});

const uri = (!process.argv.includes('--localdb') && process.env.MONGODB_URI) ? process.env.MONGODB_URI : 'mongodb://127.0.0.1:27017/habits';

console.log('connecting to : ', uri)

// CONNECT TO MONGODB
const { mongoose } = require('mongoose');
mongoose.set('sanitizeFilter', true);
mongoose.connect(uri);

// CREATE SCHEMAS & MODELS
const userSchema = new mongoose.Schema({
  username : { type: String, required: true, unique: true },
  //email : { type: String, required: false, unique: false },
  created_date : { type: Number, required: true },
  updated_date : { type: Number, required: true },
  password_hash : { type: String, required: false }
});

userSchema.methods.hashPassword = async function(password) {
  return bcrypt.hash(password, saltRounds);
};

const User = mongoose.model('User', userSchema);
User.init().then(() => {
  console.log('User indexes created');
});

const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000;

const sessionSchema = new mongoose.Schema({
  token_hash: { type: String, required: true, unique: true },
  username: { type: String, required: true },
  created_date: { type: Number, required: true },
  expires_at: { type: Date, required: true, expires: 0 }
});

const Session = mongoose.model('Session', sessionSchema);
Session.init().then(() => {
  console.log('Session indexes created');
});

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

async function createSession(username) {
  const token = crypto.randomBytes(32).toString('base64url');
  await Session.create({
    token_hash: hashToken(token),
    username,
    created_date: Date.now(),
    expires_at: new Date(Date.now() + SESSION_TTL_MS)
  });
  return token;
}

async function requireAuth(req, res, next) {
  try {
    const match = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
    const session = match && await Session.findOne({ token_hash: hashToken(match[1]) });
    if (!session || session.expires_at < new Date())
      return res.status(401).json({ message: 'Not logged in' });
    if (session.expires_at - Date.now() < SESSION_TTL_MS - SESSION_REFRESH_MS) {
      session.expires_at = new Date(Date.now() + SESSION_TTL_MS);
      await session.save();
    }
    req.username = session.username;
    req.sessionId = session._id;
    next();
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
}

const validPassword = (password) => typeof password === 'string' && password.length > 0;

const habitSchema = new mongoose.Schema({
  owner_username : { type : String, required : true },
  title : { type: String, required: true },
  doneDates: { type: [String], required: true },
  frequency : String,
  status : String,
  created_date : { type: Number, required: true },
  updated_date : { type: Number, required: true }
});

const Habit = mongoose.model('Habit', habitSchema);
Habit.init().then(() => {
  console.log('Habit indexes created');
});

const todoSchema = new mongoose.Schema({
  title: { type: String, required: true },
  status: { type: String, enum: ["incomplete", "complete", "archived", "snoozed"] },
  // NOTE: status=snoozed actually means PINNED. I didn't want to change the backend.
  // see: https://github.com/joshcull3n/stuff/pull/16
  description: String,
  category: String,
  due_date: Number,
  completed_date: Number,
  username: { type: String, required: true },
  created_date: { type: Number, required: true },
  updated_date: { type: Number, required: true },
  snooze_date: Number, // NOTE: snooze_date is actually the date the item was PINNED
  order: Number,
  priority: { type: Boolean, default: false },
  repeat: {
    type: new mongoose.Schema({
      every: { type: Number, required: true },
      unit: { type: String, enum: ['days', 'weeks', 'months'], required: true },
      start: { type: Number, required: true }
    }, { _id: false }),
    default: null
  },
  reappear_date: Number,
  completion_log: { type: [Number], default: [] }
});

const Todo = mongoose.model('Todo', todoSchema);
Todo.init().then(() => {
  console.log('Todo indexes created');
})

// clean* validators return undefined if absent, INVALID if malformed, otherwise the cleaned value
const INVALID = Symbol('invalid');

function cleanRepeat(repeat) {
  if (repeat === undefined)
    return undefined;
  if (repeat === null)
    return null;
  const every = Number(repeat.every);
  const start = Number(repeat.start);
  if (!Number.isInteger(every) || every < 1 || every > 365)
    return INVALID;
  if (!['days', 'weeks', 'months'].includes(repeat.unit) || !Number.isFinite(start))
    return INVALID;
  return { every, unit: repeat.unit, start };
}

function cleanCompletionLog(log) {
  if (log === undefined)
    return undefined;
  if (!Array.isArray(log) || log.length > 10000 || !log.every(Number.isFinite))
    return INVALID;
  return log;
}

function cleanOptionalNumber(value) {
  if (value === undefined || value === null)
    return value;
  return Number.isFinite(value) ? value : INVALID;
}

// ALLOW APP TO PROCESS JSON IN REQUEST BODY
app.use(express.json());

// ROUTE ENDPOINTS
// base 'u up?' checks
app.get(`/habits/`, async (req, res) => {
  try {
    res.status(200).json('I\'m up wyd');
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
})

// ACCOUNT URLS
async function verifyUser(username, password) {
  const user = await User.findOne({username});
  try {
    if (user && await bcrypt.compare(password, user.password_hash))
      return true
    else
      return false
  } catch (error) {
    console.error('Error verifying user: ', error);
    return false;
  }
}

// verify password
app.post('/login', loginLimitByIp, loginLimitByUsername, async (req, res) => {
  try {
    const username = req.body.username;
    const password = req.body.password;
    const user = await User.findOne({ username: username });
    if (!user)
      return res.status(404).json({ message : 'User not found' })
    if (!validPassword(password))
      return res.status(400).json({ message: 'Password required' });
    if (!user.password_hash) {
      user.password_hash = await user.hashPassword(password);
      user.updated_date = Date.now();
      await user.save();
      console.log('password set for:', username);
    }
    const verified = await verifyUser(username, password);
    if (verified) {
      console.log('user login success:', username);
      return res.status(200).json({ username, token: await createSession(username) });
    }
    else {
      console.log('user login failed:', username);
      return res.status(401).json({message: 'incorrect password'})
    }
  }
  catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

app.post('/logout', requireAuth, async (req, res) => {
  try {
    await Session.deleteOne({ _id: req.sessionId });
    res.json({ message: 'logged out' });
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// create new user
app.post('/habits/users/', signupLimit, async (req, res) => {
  try {
    const username = req.body.username;
    const password = req.body.password;
    if (typeof username !== 'string' || !username.trim())
      return res.status(400).json({ message: 'Username required' });
    if (!validPassword(password))
      return res.status(400).json({ message: 'Password required' });
    if (await User.exists({ username }))
      return res.status(409).json({ message: 'Username taken' });
    const date = new Date().getTime();
    const user = new User({ 
      username: username, 
      created_date: date, 
      updated_date: date 
    });
    user.password_hash = await user.hashPassword(password);
    await user.save();
    console.log('user created:', username);
    res.status(201).json({ username, token: await createSession(username) });
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// get user info
app.get('/habits/users/', async (req, res) => {
  try {
    const username = req.query.username;
    const user = await User.findOne({ username: username });
    if (!user)
      return res.status(404).json({ message : 'User not found' })
    const userResp = {
      username : user.username,
      created_date: user.created_date,
      updated_date: user.updated_date,
      password_protected: Boolean(user.password_hash)
    }
    console.log(username, 'is using habits');
    return res.json(userResp);
  }
  catch (error) {
    return res.status(500).json({ message: error.message });
  }
});

// HABITS URLS
// get all habits for user
app.get('/habits/habits/', requireAuth, async (req, res) => {
  try {
    const username = req.username;
    const user_habits = await Habit.find({ owner_username: username });
    res.json(user_habits);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// create new habit for user
app.post('/habits/habits/', requireAuth, async (req, res) => {
  try {
    const username = req.username;
    const newHabitTitle = req.body.title;
    const date = new Date().getTime();

    const newHabit = new Habit({ 
      owner_username: username, 
      title: newHabitTitle, 
      doneDates: [], 
      created_date: date, 
      updated_date: date 
    });
    await newHabit.save();

    res.status(201).json(newHabit);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// update habit dates
app.patch('/habits/habits/', requireAuth, async (req, res) => {
  try {
    const habitId = req.body.id;
    const newDates = req.body.dates;
    const updated_date = new Date().getTime();
    
    // validation
    if (!Array.isArray(newDates))
      return res.status(400).json('Dates must be in an array');
    const regex = /^\d{4}\/\d{2}\/\d{2}$/;
    for (const date of newDates) {
      const tempDate = new Date(date);
      if (!regex.test(date) || !(tempDate instanceof Date && !isNaN(tempDate)))
        return res.status(400).json('Invalid date in date array');
    };
    
    const updatedHabit = await Habit.findOneAndUpdate({ _id: habitId, owner_username: req.username }, { 
      $set: { doneDates: newDates , updated_date: updated_date },
      $inc: { __v: 1 }
    }, { new: true });
    if (!updatedHabit)
      return res.status(404).json({ message: 'Habit not found' });

    res.json(updatedHabit);
  } 
  catch (error) {
    res.status(500).json('Error updating habit');
  }
});

app.put('/habits/habits', requireAuth, async (req, res) => {
  try {
    const username = req.username;
    const newHabits = req.body.habits;
    if (!Array.isArray(newHabits))
      return res.status(400).json({ message: 'Habits must be an array' });
    const existingHabits = await Habit.find({ owner_username: username });

    // delete habits not in the new set
    const habitsToDelete = existingHabits.filter(oldHabit => !newHabits.some(newHabit => newHabit._id === oldHabit._id.toString()));
    await Habit.deleteMany({_id: mongoose.trusted({$in: habitsToDelete.map(habit => habit._id)})});

    // update habits that are in both sets
    const habitsToUpdate = existingHabits.filter(oldHabit => newHabits.some(newHabit => newHabit._id === oldHabit._id.toString()));
    var updatedHabits = 0;
    for (let habit of habitsToUpdate) {
      const updatedData = newHabits.find(newHabit => newHabit._id == habit._id.toString());

      // if date arrays are different, update the object
      function dateArraysAreEqual() {
        var arr1 = habit.doneDates;
        var arr2 = updatedData.doneDates;
        if (arr1.length !== arr2.length) {
          return false;
        }
        for (let i = 0; i < arr1.length; i++) {
          if (arr1[i] !== arr2[i]) {
              return false;
          }
        }
        return true;
      }

      if (!dateArraysAreEqual()) {
        const updatedDate = new Date().getTime();
        habit.doneDates = updatedData.doneDates;
        habit.updated_date = updatedDate;
        updatedHabits++;
      }
      
      await habit.save();
    }

    // create habits that are not in the existing set
    const habitsToCreate = newHabits.filter(newHabit => !existingHabits.some(oldHabit => newHabit._id === oldHabit._id.toString()));
    const date = new Date().getTime();
    await Habit.insertMany(habitsToCreate.map(habit => ({
      ...habit,
      owner_username: username,
      created_date: date,
      updated_date: date
    })));
    const outHabits = await Habit.find({ owner_username: username });
    res.status(200).json({
      changes: { deleted: habitsToDelete.length, updated: updatedHabits, created: habitsToCreate.length},
      habits : outHabits
    });
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// delete habit
app.delete('/habits/habits/', requireAuth, async (req, res) => {
  try {
    const habitId = req.query.id;
    const result = await Habit.findOneAndDelete({ _id: habitId, owner_username: req.username });

    if (result)
      res.json(`Habit ${habitId} was deleted`);
    else
      res.status(404).json(`Habit with ID ${habitId} was not found`);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// TODOS URLS
// get all todos for user
app.get('/todos/', (req, res, next) => {
  if (req.query.username === undefined && !req.get('Authorization'))
    return res.status(200).json('I\'m up wyd');
  next();
}, requireAuth, async (req, res) => {
  try {
    const username = req.username;
    const user_todos = await Todo.find({ username: username });
    res.json(user_todos);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// create new todo for user
app.post('/todos/', requireAuth, async (req, res) => {
  try {
    const username = req.username;
    const todoBody = req.body.todo;

    const repeat = cleanRepeat(todoBody.repeat);
    if (repeat === INVALID)
      return res.status(400).json({ message: 'Invalid repeat' });

    const todo = new Todo({ 
      username: username, 
      priority: Boolean(todoBody.priority),
      repeat: repeat || null,
      title: todoBody.title,
      status: todoBody.status,
      description: todoBody.description,
      category: todoBody.category,
      due_date: todoBody.due,
      completed_date: todoBody.completed_date,
      created_date: todoBody.created_date, 
      updated_date: todoBody.updated_date,
      snooze_date: todoBody.snooze_date,
      order: todoBody.order,
    });
    await todo.save();

    res.status(201).json(todo);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// update todo
app.patch('/todos/', requireAuth, async (req, res) => {
  try {
    const date = new Date().getTime();
    const todoId = req.body._id;
    const newTitle = req.body.title;
    const newStatus = req.body.status;
    const newDescription = req.body.description;
    const newCategory = req.body.category;
    const newDueDate = req.body.dueDate;
    const newOrder = req.body.order;
    const newSnoozeDate = req.body.snooze_date;
    const completedDate = req.body.completed_date;
    const newPriority = req.body.priority === undefined ? undefined : Boolean(req.body.priority);
    const newRepeat = cleanRepeat(req.body.repeat);
    const newReappearDate = cleanOptionalNumber(req.body.reappear_date);
    const newCompletionLog = cleanCompletionLog(req.body.completion_log);
    if ([newRepeat, newReappearDate, newCompletionLog].includes(INVALID))
      return res.status(400).json({ message: 'Invalid todo fields' });

    const updateData = {
      title: newTitle,
      status: newStatus,
      description: newDescription,
      category: newCategory,
      due_date: newDueDate,
      order: newOrder,
      updated_date: date,
      completed_date: completedDate,
      snooze_date: newSnoozeDate,
      priority: newPriority,
      repeat: newRepeat,
      reappear_date: newReappearDate,
      completion_log: newCompletionLog
    }
    const cleanUpdateData = Object.fromEntries(
      Object.entries(updateData).filter(([_, value]) => value !== undefined)
    );
    
    const updatedTodo = await Todo.findOneAndUpdate({ _id: todoId, username: req.username }, { $set: cleanUpdateData, $inc: { __v: 1 } }, { new: true });
    if (!updatedTodo)
      return res.status(404).json({ message: 'Todo not found' });

    res.json(updatedTodo);
  } 
  catch (error) {
    res.status(500).json('Error updating todo');
  }
});

// delete todo
app.delete('/todos/', requireAuth, async (req, res) => {
  try {
    const todoId = req.body.id;
    const result = await Todo.findOneAndDelete({ _id: todoId, username: req.username });

    if (result)
      res.json(`Todo ${todoId} was deleted`);
    else
      res.status(404).json(`Todo with ID ${todoId} was not found`);
  }
  catch (error) {
    res.status(500).json({ message: error.message });
  }
});
