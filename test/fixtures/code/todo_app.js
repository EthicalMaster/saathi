export function addTask(tasks, title) {
  return [...tasks, { title, done: false }];
}

export function completeTask(tasks, index) {
  return tasks.map((task, idx) => (idx === index ? { ...task, done: true } : task));
}

export function formatTasks(tasks) {
  return tasks
    .map((task, idx) => `${idx + 1}. [${task.done ? 'x' : ' '}] ${task.title}`)
    .join('\n');
}

const demo = completeTask(addTask(addTask([], 'Read docs'), 'Ship Saathi'), 1);
console.log(formatTasks(demo));
