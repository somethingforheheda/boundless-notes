from unittest import TestCase
from ops.tunnel import watch_connection


class TestReconnect(TestCase):
    def test_interruption_and_recovery(self):
        states = iter([True, False, False, True, True])
        attempts, pauses = [], []
        watch_connection(lambda: len(pauses)<4, lambda:next(states),
                         lambda:attempts.append(1), pauses.append)
        self.assertEqual(attempts,[1])
        self.assertEqual(pauses,[2,1,2,2])

    def test_stop_cancels_reconnect(self):
        pauses=[]
        watch_connection(lambda: not pauses,lambda:False,
                         lambda:self.fail('Should stay disconnected'),pauses.append)
        self.assertEqual(pauses,[1])

    def test_backoff_and_retry_limit(self):
        attempts, pauses = [], []
        watch_connection(lambda:True,lambda:False,lambda:attempts.append(len(pauses)),pauses.append)
        self.assertEqual(len(attempts),12)
        self.assertEqual(attempts[:4],[1,3,7,15])
        self.assertEqual(attempts[-1]-attempts[-2],60)
