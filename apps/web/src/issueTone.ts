/** Stable color for a tracker or status name, without relying on server IDs. */
export function tone(name: string) {
  const normalized = name.toLowerCase();
  const known: Record<string, string> = {
    bug: 'red',
    task: 'blue',
    'sub task': 'violet',
    'user story': 'amber',
    support: 'green',
    new: 'blue',
    'in progress': 'amber',
    resolved: 'green',
    done: 'green',
    closed: 'gray',
    rejected: 'red',
    feedback: 'violet',
  };
  if (known[normalized]) return known[normalized];
  return ['blue', 'violet', 'amber', 'green'][
    Array.from(normalized).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 4
  ];
}
