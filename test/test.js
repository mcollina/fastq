'use strict'

/* eslint-disable no-var */

var test = require('tape')
var buildQueue = require('../')

test('concurrency', function (t) {
  t.plan(6)
  t.throws(buildQueue.bind(null, worker, 0))
  t.throws(buildQueue.bind(null, worker, NaN))
  t.doesNotThrow(buildQueue.bind(null, worker, 1))

  var queue = buildQueue(worker, 1)
  t.throws(function () {
    queue.concurrency = 0
  })
  t.throws(function () {
    queue.concurrency = NaN
  })
  t.doesNotThrow(function () {
    queue.concurrency = 2
  })

  function worker (arg, cb) {
    cb(null, true)
  }
})

test('worker execution', function (t) {
  t.plan(3)

  var queue = buildQueue(worker, 1)

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  })

  function worker (arg, cb) {
    t.equal(arg, 42)
    cb(null, true)
  }
})

test('limit', function (t) {
  t.plan(4)

  var expected = [10, 0]
  var queue = buildQueue(worker, 1)

  queue.push(10, result)
  queue.push(0, result)

  function result (err, arg) {
    t.error(err, 'no error')
    t.equal(arg, expected.shift(), 'the result matches')
  }

  function worker (arg, cb) {
    setTimeout(cb, arg, null, arg)
  }
})

test('multiple executions', function (t) {
  t.plan(15)

  var queue = buildQueue(worker, 1)
  var toExec = [1, 2, 3, 4, 5]
  var count = 0

  toExec.forEach(function (task) {
    queue.push(task, done)
  })

  function done (err, result) {
    t.error(err, 'no error')
    t.equal(result, toExec[count - 1], 'the result matches')
  }

  function worker (arg, cb) {
    t.equal(arg, toExec[count], 'arg matches')
    count++
    setImmediate(cb, null, arg)
  }
})

test('multiple executions, one after another', function (t) {
  t.plan(15)

  var queue = buildQueue(worker, 1)
  var toExec = [1, 2, 3, 4, 5]
  var count = 0

  queue.push(toExec[0], done)

  function done (err, result) {
    t.error(err, 'no error')
    t.equal(result, toExec[count - 1], 'the result matches')
    if (count < toExec.length) {
      queue.push(toExec[count], done)
    }
  }

  function worker (arg, cb) {
    t.equal(arg, toExec[count], 'arg matches')
    count++
    setImmediate(cb, null, arg)
  }
})

test('set this', function (t) {
  t.plan(3)

  var that = {}
  var queue = buildQueue(that, worker, 1)

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(this, that, 'this matches')
  })

  function worker (arg, cb) {
    t.equal(this, that, 'this matches')
    cb(null, true)
  }
})

test('drain', function (t) {
  t.plan(4)

  var queue = buildQueue(worker, 1)
  var worked = false

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  })

  queue.drain = function () {
    t.equal(true, worked, 'drained')
  }

  function worker (arg, cb) {
    t.equal(arg, 42)
    worked = true
    setImmediate(cb, null, true)
  }
})

test('pause && resume', function (t) {
  t.plan(13)

  var queue = buildQueue(worker, 1)
  var worked = false
  var expected = [42, 24]

  t.notOk(queue.paused, 'it should not be paused')

  queue.pause()

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  })

  queue.push(24, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  })

  t.notOk(worked, 'it should be paused')
  t.ok(queue.paused, 'it should be paused')

  queue.resume()
  queue.pause()
  queue.resume()
  queue.resume() // second resume is a no-op

  function worker (arg, cb) {
    t.notOk(queue.paused, 'it should not be paused')
    t.ok(queue.running() <= queue.concurrency, 'should respect the concurrency')
    t.equal(arg, expected.shift())
    worked = true
    process.nextTick(function () { cb(null, true) })
  }
})

test('pause synchronously during resume', function (t) {
  t.plan(14)

  var processed = []
  var queue = buildQueue(function (value, cb) {
    processed.push(value)
    queue.pause()
    cb(null, value)
  }, 1)

  queue.pause()
  queue.push(1, function (err, result) {
    t.error(err, 'first task has no error')
    t.equal(result, 1, 'first result matches')
  })
  queue.push(2, function (err, result) {
    t.error(err, 'second task has no error')
    t.equal(result, 2, 'second result matches')
  })

  queue.resume()
  t.ok(queue.paused, 'worker pause is preserved')
  t.deepEqual(processed, [1], 'only the first task runs')
  t.deepEqual(queue.getQueue(), [2], 'second task stays queued')
  t.equal(queue.running(), 0, 'no task remains running')
  t.equal(queue.length(), 1, 'one task remains queued')
  t.notOk(queue.idle(), 'queue is not idle')

  queue.resume()
  t.deepEqual(processed, [1, 2], 'next resume processes remaining task')
  t.ok(queue.paused, 'second worker pause is preserved')
  t.equal(queue.running(), 0, 'running count is restored')
  t.ok(queue.idle(), 'all work has completed')
})

test('pause synchronously when increasing concurrency', function (t) {
  t.plan(10)

  var finishFirst
  var processed = []
  var queue = buildQueue(function (value, cb) {
    processed.push(value)
    if (value === 1) {
      finishFirst = cb
    } else {
      queue.pause()
      cb(null)
    }
  }, 1)

  queue.push(1)
  queue.push(2)
  queue.push(3)
  queue.concurrency = 2

  t.equal(queue.concurrency, 2, 'new concurrency is retained')
  t.ok(queue.paused, 'worker pause is preserved')
  t.deepEqual(processed, [1, 2], 'remaining task has not started')
  t.deepEqual(queue.getQueue(), [3], 'remaining task stays queued')
  t.equal(queue.running(), 1, 'first task is still active')

  finishFirst(null)
  t.equal(queue.running(), 0, 'first task can finish while paused')
  t.deepEqual(queue.getQueue(), [3], 'completion does not dispatch while paused')
  queue.resume()
  t.deepEqual(processed, [1, 2, 3], 'resume processes remaining task')
  t.ok(queue.paused, 'last worker pause is preserved')
  t.ok(queue.idle(), 'all work has completed')
})

test('pause in flight && resume', function (t) {
  t.plan(16)

  var queue = buildQueue(worker, 1)
  var expected = [42, 24, 12]

  t.notOk(queue.paused, 'it should not be paused')

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
    t.ok(queue.paused, 'it should be paused')
    process.nextTick(function () {
      queue.resume()
      queue.pause()
      queue.resume()
    })
  })

  queue.push(24, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
    t.notOk(queue.paused, 'it should not be paused')
  })

  queue.push(12, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
    t.notOk(queue.paused, 'it should not be paused')
  })

  queue.pause()

  function worker (arg, cb) {
    t.ok(queue.running() <= queue.concurrency, 'should respect the concurrency')
    t.equal(arg, expected.shift())
    process.nextTick(function () { cb(null, true) })
  }
})

test('altering concurrency', function (t) {
  t.plan(24)

  var queue = buildQueue(worker, 1)

  queue.push(24, workDone)
  queue.push(24, workDone)
  queue.push(24, workDone)

  queue.pause()

  queue.concurrency = 3 // concurrency changes are ignored while paused
  queue.concurrency = 2

  queue.resume()

  t.equal(queue.running(), 2, '2 jobs running')

  queue.concurrency = 3

  t.equal(queue.running(), 3, '3 jobs running')

  queue.concurrency = 1

  t.equal(queue.running(), 3, '3 jobs running') // running jobs can't be killed

  queue.push(24, workDone)
  queue.push(24, workDone)
  queue.push(24, workDone)
  queue.push(24, workDone)

  function workDone (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  }

  function worker (arg, cb) {
    t.ok(queue.running() <= queue.concurrency, 'should respect the concurrency')
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('idle()', function (t) {
  t.plan(12)

  var queue = buildQueue(worker, 1)

  t.ok(queue.idle(), 'queue is idle')

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
    t.notOk(queue.idle(), 'queue is not idle')
  })

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
    // it will go idle after executing this function
    setImmediate(function () {
      t.ok(queue.idle(), 'queue is now idle')
    })
  })

  t.notOk(queue.idle(), 'queue is not idle')

  function worker (arg, cb) {
    t.notOk(queue.idle(), 'queue is not idle')
    t.equal(arg, 42)
    setImmediate(cb, null, true)
  }
})

test('saturated', function (t) {
  t.plan(9)

  var queue = buildQueue(worker, 1)
  var preworked = 0
  var worked = 0

  queue.saturated = function () {
    t.pass('saturated')
    t.equal(preworked, 1, 'started 1 task')
    t.equal(worked, 0, 'worked zero task')
  }

  queue.push(42, done)
  queue.push(42, done)

  function done (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  }

  function worker (arg, cb) {
    t.equal(arg, 42)
    preworked++
    setImmediate(function () {
      worked++
      cb(null, true)
    })
  }
})

test('length', function (t) {
  t.plan(7)

  var queue = buildQueue(worker, 1)

  t.equal(queue.length(), 0, 'nothing waiting')
  queue.push(42, done)
  t.equal(queue.length(), 0, 'nothing waiting')
  queue.push(42, done)
  t.equal(queue.length(), 1, 'one task waiting')
  queue.push(42, done)
  t.equal(queue.length(), 2, 'two tasks waiting')

  function done (err, result) {
    t.error(err, 'no error')
  }

  function worker (arg, cb) {
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('getQueue', function (t) {
  t.plan(10)

  var queue = buildQueue(worker, 1)

  t.equal(queue.getQueue().length, 0, 'nothing waiting')
  queue.push(42, done)
  t.equal(queue.getQueue().length, 0, 'nothing waiting')
  queue.push(42, done)
  t.equal(queue.getQueue().length, 1, 'one task waiting')
  t.equal(queue.getQueue()[0], 42, 'should be equal')
  queue.push(43, done)
  t.equal(queue.getQueue().length, 2, 'two tasks waiting')
  t.equal(queue.getQueue()[0], 42, 'should be equal')
  t.equal(queue.getQueue()[1], 43, 'should be equal')

  function done (err, result) {
    t.error(err, 'no error')
  }

  function worker (arg, cb) {
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('unshift', function (t) {
  t.plan(8)

  var queue = buildQueue(worker, 1)
  var expected = [1, 2, 3, 4]

  queue.push(1, done)
  queue.push(4, done)
  queue.unshift(3, done)
  queue.unshift(2, done)

  function done (err, result) {
    t.error(err, 'no error')
  }

  function worker (arg, cb) {
    t.equal(expected.shift(), arg, 'tasks come in order')
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('unshift && empty', function (t) {
  t.plan(2)

  var queue = buildQueue(worker, 1)
  var completed = false

  queue.pause()

  queue.empty = function () {
    t.notOk(completed, 'the task has not completed yet')
  }

  queue.unshift(1, done)

  queue.resume()

  function done (err, result) {
    completed = true
    t.error(err, 'no error')
  }

  function worker (arg, cb) {
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('push && empty', function (t) {
  t.plan(2)

  var queue = buildQueue(worker, 1)
  var completed = false

  queue.pause()

  queue.empty = function () {
    t.notOk(completed, 'the task has not completed yet')
  }

  queue.push(1, done)

  queue.resume()

  function done (err, result) {
    completed = true
    t.error(err, 'no error')
  }

  function worker (arg, cb) {
    setImmediate(function () {
      cb(null, true)
    })
  }
})

var synchronousEmptyMethods = ['push', 'unshift']
synchronousEmptyMethods.forEach(function (method) {
  [1, 2, 3].forEach(function (concurrency) {
    test(method + ' && empty with synchronous workers and concurrency ' + concurrency, function (t) {
      var events = []
      var completed = []
      var completedAtEmpty = []
      var queue = buildQueue(function (value, callback) {
        callback(null, value)
      }, concurrency)

      queue.empty = function () {
        events.push('empty')
        completedAtEmpty.push(completed.length)
      }
      queue.drain = function () {
        events.push('drain')
      }
      queue.pause()
      queue[method](1, done)
      queue[method](2, done)
      queue[method](3, done)
      queue.resume()

      t.deepEqual(events, ['empty', 'drain'], 'empty fires once before drain')
      t.deepEqual(completedAtEmpty, [2], 'the last assigned task has not completed yet')
      t.deepEqual(completed, method === 'push' ? [1, 2, 3] : [3, 2, 1], 'all tasks complete in order')
      t.ok(queue.idle(), 'queue is idle')
      t.end()

      function done (err, value) {
        t.error(err, 'task completes without error')
        completed.push(value)
      }
    })
  })
})

test('empty can enqueue another task with a synchronous worker', function (t) {
  var completed = []
  var emptyCount = 0
  var drainCount = 0
  var queue = buildQueue(function (value, callback) {
    completed.push(value)
    callback()
  }, 1)
  queue.empty = function () {
    if (++emptyCount === 1) queue.push(2)
  }
  queue.drain = function () {
    drainCount++
  }
  queue.pause()
  queue.push(1)
  queue.resume()

  t.deepEqual(completed, [1, 2], 'both assigned tasks run')
  t.equal(emptyCount, 2, 'each queued batch emits empty once')
  t.equal(drainCount, 1, 'drain waits for the enqueued task')
  t.ok(queue.idle(), 'queue is idle')
  t.end()
})

test('pausing in empty does not stop the assigned task', function (t) {
  var completed = []
  var queue = buildQueue(function (value, callback) {
    completed.push(value)
    callback()
  }, 1)
  queue.empty = function () {
    queue.pause()
  }
  queue.pause()
  queue.push(1)
  queue.resume()

  t.deepEqual(completed, [1], 'the assigned task still runs')
  t.ok(queue.paused, 'the queue remains paused')
  t.ok(queue.idle(), 'no task remains active or queued')
  t.end()
})

test('kill', function (t) {
  t.plan(5)

  var queue = buildQueue(worker, 1)
  var expected = [1]

  var predrain = queue.drain

  queue.drain = function drain () {
    t.fail('drain should never be called')
  }

  queue.push(1, done)
  queue.push(4, done)
  queue.unshift(3, done)
  queue.unshift(2, done)
  queue.kill()

  function done (err, result) {
    t.error(err, 'no error')
    setImmediate(function () {
      t.equal(queue.length(), 0, 'no queued tasks')
      t.equal(queue.running(), 0, 'no running tasks')
      t.equal(queue.drain, predrain, 'drain is back to default')
    })
  }

  function worker (arg, cb) {
    t.equal(expected.shift(), arg, 'tasks come in order')
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('killAndDrain', function (t) {
  t.plan(6)

  var queue = buildQueue(worker, 1)
  var expected = [1]

  var predrain = queue.drain

  queue.drain = function drain () {
    t.pass('drain has been called')
  }

  queue.push(1, done)
  queue.push(4, done)
  queue.unshift(3, done)
  queue.unshift(2, done)
  queue.killAndDrain()

  function done (err, result) {
    t.error(err, 'no error')
    setImmediate(function () {
      t.equal(queue.length(), 0, 'no queued tasks')
      t.equal(queue.running(), 0, 'no running tasks')
      t.equal(queue.drain, predrain, 'drain is back to default')
    })
  }

  function worker (arg, cb) {
    t.equal(expected.shift(), arg, 'tasks come in order')
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('pause && idle', function (t) {
  t.plan(11)

  var queue = buildQueue(worker, 1)
  var worked = false

  t.notOk(queue.paused, 'it should not be paused')
  t.ok(queue.idle(), 'should be idle')

  queue.pause()

  queue.push(42, function (err, result) {
    t.error(err, 'no error')
    t.equal(result, true, 'result matches')
  })

  t.notOk(worked, 'it should be paused')
  t.ok(queue.paused, 'it should be paused')
  t.notOk(queue.idle(), 'should not be idle')

  queue.resume()

  t.notOk(queue.paused, 'it should not be paused')
  t.notOk(queue.idle(), 'it should not be idle')

  function worker (arg, cb) {
    t.equal(arg, 42)
    worked = true
    process.nextTick(cb.bind(null, null, true))
    process.nextTick(function () {
      t.ok(queue.idle(), 'is should be idle')
    })
  }
})

test('push without cb', function (t) {
  t.plan(1)

  var queue = buildQueue(worker, 1)

  queue.push(42)

  function worker (arg, cb) {
    t.equal(arg, 42)
    cb()
  }
})

test('unshift without cb', function (t) {
  t.plan(1)

  var queue = buildQueue(worker, 1)

  queue.unshift(42)

  function worker (arg, cb) {
    t.equal(arg, 42)
    cb()
  }
})

test('push with worker throwing error', function (t) {
  t.plan(5)
  var q = buildQueue(function (task, cb) {
    cb(new Error('test error'), null)
  }, 1)
  q.error(function (err, task) {
    t.ok(err instanceof Error, 'global error handler should catch the error')
    t.match(err.message, /test error/, 'error message should be "test error"')
    t.equal(task, 42, 'The task executed should be passed')
  })
  q.push(42, function (err) {
    t.ok(err instanceof Error, 'push callback should catch the error')
    t.match(err.message, /test error/, 'error message should be "test error"')
  })
})

test('unshift with worker throwing error', function (t) {
  t.plan(5)
  var q = buildQueue(function (task, cb) {
    cb(new Error('test error'), null)
  }, 1)
  q.error(function (err, task) {
    t.ok(err instanceof Error, 'global error handler should catch the error')
    t.match(err.message, /test error/, 'error message should be "test error"')
    t.equal(task, 42, 'The task executed should be passed')
  })
  q.unshift(42, function (err) {
    t.ok(err instanceof Error, 'unshift callback should catch the error')
    t.match(err.message, /test error/, 'error message should be "test error"')
  })
})

test('pause/resume should trigger drain event', function (t) {
  t.plan(1)

  var queue = buildQueue(worker, 1)
  queue.pause()
  queue.drain = function () {
    t.pass('drain should be called')
  }

  function worker (arg, cb) {
    cb(null, true)
  }

  queue.resume()
})

test('paused flag', function (t) {
  t.plan(2)

  var queue = buildQueue(function (arg, cb) {
    cb(null)
  }, 1)
  t.equal(queue.paused, false)
  queue.pause()
  t.equal(queue.paused, true)
})

test('abort', function (t) {
  t.plan(11)

  var queue = buildQueue(worker, 1)
  var abortedTasks = 0

  var predrain = queue.drain

  queue.drain = function drain () {
    t.fail('drain should never be called')
  }

  // Pause queue to prevent tasks from starting
  queue.pause()
  queue.push(1, doneAborted)
  queue.push(4, doneAborted)
  queue.unshift(3, doneAborted)
  queue.unshift(2, doneAborted)

  // Abort all queued tasks
  queue.abort()

  // Verify state after abort
  t.equal(queue.length(), 0, 'no queued tasks after abort')
  t.equal(queue.drain, predrain, 'drain is back to default')

  setImmediate(function () {
    t.equal(abortedTasks, 4, 'all queued tasks were aborted')
  })

  function doneAborted (err) {
    t.ok(err, 'error is present')
    t.equal(err.message, 'abort', 'error message is abort')
    abortedTasks++
  }

  function worker (arg, cb) {
    t.fail('worker should not be called')
    setImmediate(function () {
      cb(null, true)
    })
  }
})

test('abort preserves running count and concurrency', function (t) {
  t.plan(6)

  var started = []
  var finish = []
  var queue = buildQueue(worker, 1)

  queue.push(1)
  queue.push(2)
  queue.abort()

  t.equal(queue.running(), 1, 'running task is preserved')

  queue.push(3)
  t.deepEqual(started, [1], 'new task does not exceed concurrency')

  finish.shift()()

  t.deepEqual(started, [1, 3], 'new task starts after the running task')
  t.equal(queue.running(), 1, 'replacement task is counted')

  finish.shift()()

  t.equal(queue.running(), 0, 'running returns to zero')
  t.ok(queue.idle(), 'queue is idle')

  function worker (task, cb) {
    started.push(task)
    finish.push(function () {
      cb(null, task)
    })
  }
})

test('abort callbacks can safely add tasks', function (t) {
  t.plan(8)

  var expected = ['active', 'new-1-a', 'new-1-b', 'new-2-a', 'new-2-b']
  var started = []
  var finish = []
  var queue = buildQueue(worker, 1)

  queue.push('active')
  queue.push('aborted-1', requeue('1'))
  queue.push('aborted-2', requeue('2'))
  queue.abort()

  t.equal(queue.running(), 1, 'running task is preserved')
  t.equal(queue.length(), 4, 'tasks added by callbacks remain queued')
  t.deepEqual(started, ['active'], 'added tasks wait for the running task')

  for (var i = 0; i < expected.length; i++) {
    finish.shift()()
  }

  t.deepEqual(started, expected, 'added tasks are processed once in order')
  t.equal(queue.running(), 0, 'running returns to zero')
  t.ok(queue.idle(), 'queue is idle')

  function requeue (suffix) {
    return function (err) {
      t.equal(err.message, 'abort', 'callback receives abort error')
      queue.push('new-' + suffix + '-a')
      queue.push('new-' + suffix + '-b')
    }
  }

  function worker (task, cb) {
    started.push(task)
    finish.push(function () {
      cb(null, task)
    })
  }
})

test('abort with error handler', function (t) {
  t.plan(7)

  var queue = buildQueue(worker, 1)
  var errorHandlerCalled = 0

  queue.error(function (err, task) {
    t.equal(err.message, 'abort', 'error handler receives abort error')
    t.ok(task !== null, 'error handler receives task value')
    errorHandlerCalled++
  })

  // Pause queue to prevent tasks from starting
  queue.pause()
  queue.push(1, doneAborted)
  queue.push(2, doneAborted)

  // Abort all queued tasks
  queue.abort()

  setImmediate(function () {
    t.equal(errorHandlerCalled, 2, 'error handler called for all aborted tasks')
  })

  function doneAborted (err) {
    t.ok(err, 'callback receives error')
  }

  function worker (arg, cb) {
    t.fail('worker should not be called')
    setImmediate(function () {
      cb(null, true)
    })
  }
})
