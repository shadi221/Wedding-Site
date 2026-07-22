const { createEvent } = require('../eventStore');

const [, , id, coupleNames, welcomeMessage = 'Share your favorite moments with us!'] = process.argv;

if (!id || !coupleNames) {
  console.error('Usage: npm run create-event -- <event-id> "Couple Names" ["Welcome message"]');
  process.exit(1);
}

if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
  console.error('Event ID must contain lowercase letters, numbers, and single hyphens only.');
  process.exit(1);
}

try {
  const result = createEvent({
    id,
    coupleNames,
    welcomeMessage,
    backgroundImageUrl: '/assets/wedding-bg.jpg',
    accentColor: '#9a7044'
  });

  console.log(`Event created: /event/${result.event.id}`);
  console.log(`Admin link: /admin/event/${result.event.id}?token=${result.adminToken}`);
  console.log('Save the admin link now. The token cannot be recovered from the database.');
} catch (error) {
  if (String(error.message).includes('UNIQUE constraint failed')) {
    console.error(`An event with the ID "${id}" already exists.`);
  } else {
    console.error(error.message);
  }
  process.exit(1);
}
