const { generateDueRecurringExpenses } = require('./recurringExpenseService');

const startRecurringExpenseScheduler = ({ intervalMs = 60000 } = {}) => {
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await generateDueRecurringExpenses();
      if (result.generated > 0) {
        console.info(`[Recurring expenses] Generated ${result.generated} scheduled expense(s).`);
      }
    } catch (error) {
      console.error(`[Recurring expenses] Schedule generation failed: ${error.message}`);
    } finally {
      running = false;
    }
  };

  void run();
  const timer = setInterval(run, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
};

module.exports = { startRecurringExpenseScheduler };
