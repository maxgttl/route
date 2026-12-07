import socket
import unittest

from umweg import net


class FakeSocket:
    def __init__(self, family, hangs):
        self.family, self.hangs, self.timeouts, self.closed = family, hangs, [], False

    def settimeout(self, value):
        self.timeouts.append(value)

    def connect(self, target):
        if self.family in self.hangs:
            raise TimeoutError("hängt")

    def close(self):
        self.closed = True


class ConnectTest(unittest.TestCase):
    def setUp(self):
        net._working.clear()
        self.made = []

    def _connect(self, hangs):
        def resolve(host, port, family, kind):
            return [(socket.AF_INET6, kind, 6, "", ("::1", port)), (socket.AF_INET, kind, 6, "", ("127.0.0.1", port))]

        def make(family, kind, proto):
            self.made.append(FakeSocket(family, hangs))
            return self.made[-1]

        return net.connect(("dienst.example", 443), 15, resolve=resolve, make=make)

    def test_hanging_ipv6_falls_back_quickly_and_is_remembered(self):
        sock = self._connect(hangs={socket.AF_INET6})
        self.assertEqual(sock.family, socket.AF_INET)
        first, second = self.made
        self.assertEqual((first.timeouts, first.closed), ([net.CONNECT_SECONDS], True))  # nur kurz gewartet
        self.assertEqual(second.timeouts, [net.CONNECT_SECONDS, 15])  # danach volle Zeit zum Lesen
        # Beim nächsten Mal gleich IPv4, ohne erst wieder IPv6 abzuwarten
        self.made.clear()
        self._connect(hangs={socket.AF_INET6})
        self.assertEqual([s.family for s in self.made], [socket.AF_INET])

    def test_order_of_system_when_all_work(self):
        self.assertEqual(self._connect(hangs=set()).family, socket.AF_INET6)

    def test_error_when_nothing_answers(self):
        with self.assertRaises(TimeoutError):
            self._connect(hangs={socket.AF_INET, socket.AF_INET6})
        self.assertTrue(all(s.closed for s in self.made))


if __name__ == "__main__":
    unittest.main()
