def add_task(tasks, title):
    tasks.append({"title": title, "done": False})
    return tasks


def complete_task(tasks, index):
    if 0 <= index < len(tasks):
        tasks[index]["done"] = True
    return tasks


def format_tasks(tasks):
    lines = []
    for idx, task in enumerate(tasks, start=1):
        mark = "x" if task["done"] else " "
        lines.append(f"{idx}. [{mark}] {task['title']}")
    return "\n".join(lines)


if __name__ == "__main__":
    items = []
    add_task(items, "Buy milk")
    add_task(items, "Practice Python")
    complete_task(items, 0)
    print(format_tasks(items))
