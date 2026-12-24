import json
import logging
from datetime import datetime
from queue import Full, Queue
from threading import Lock, Thread

from pika import BlockingConnection
from config import CONNECTION_PARAMS


_log = logging.getLogger(__name__)
_notifications = Queue(maxsize=64)
_worker_lock = Lock()
_worker = None


def _publish_notifications():
    broker_failed = False
    while True:
        queue, data = _notifications.get()
        try:
            with BlockingConnection(CONNECTION_PARAMS) as connection:
                with connection.channel() as channel:
                    channel.queue_declare(queue=queue)
                    channel.basic_publish(exchange='', routing_key=queue, body=data)
        except Exception:
            if not broker_failed:
                _log.warning("RabbitMQ notification delivery failed", exc_info=True)
            broker_failed = True
        else:
            if broker_failed:
                _log.info("RabbitMQ notification delivery recovered")
            broker_failed = False
        finally:
            _notifications.task_done()


def queue_sender(
        queue:str = "tg_notify",
        body:dict|list|None = None,
        type_msg:str="None",
        msg_from:str="CrossDaunBotV2",
        *args,
        **kwargs
):
    """
    :param type_msg: 
    :param msg_from:
    :param queue:
    :param body: желательно dict сюда
    """
    global _worker
    if CONNECTION_PARAMS is None:
        return

    data = json.dumps({
        "time": str(datetime.now()),
        "type": type_msg,
        "from": msg_from,
        "data": body,
        **kwargs,
    })
    with _worker_lock:
        if _worker is None:
            _worker = Thread(target=_publish_notifications, name="rabbitmq-notifications", daemon=True)
            _worker.start()
    try:
        _notifications.put_nowait((queue, data))
    except Full:
        # Notifications are best effort; never block callers during an outage.
        pass
