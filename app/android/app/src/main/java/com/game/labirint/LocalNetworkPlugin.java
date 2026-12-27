package com.game.labirint;

import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "LocalNetwork")
public class LocalNetworkPlugin extends Plugin {
  private static final int DISCOVERY_PORT = 37891;
  private static final String PREFIX = "LABIRINT_DISCOVER|";

  private final Handler main = new Handler(Looper.getMainLooper());
  private volatile boolean running = false;
  private ServerSocket server;
  private DatagramSocket discovery;
  private Socket socket;
  private BufferedWriter writer;
  private String roomCode;
  private static class Endpoint {
    final InetAddress address;
    final int port;
    Endpoint(InetAddress address, int port) {
      this.address = address;
      this.port = port;
    }
  }

  @PluginMethod
  public void startHost(PluginCall call) {
    String code = call.getString("code", "");
    if (code == null || code.length() != 6) {
      call.reject("invalid room code");
      return;
    }
    stopInternal();
    roomCode = code.toUpperCase();
    running = true;
    new Thread(() -> {
      try {
        server = new ServerSocket(0);
        final int port = server.getLocalPort();
        emitStatus("host-started", "Комната " + roomCode + " создана");
        startDiscoveryResponder(port);
        Socket accepted = server.accept();
        attachSocket(accepted);
        resolve(call);
      } catch (Exception e) {
        emitStatus("error", "Локальный сервер: " + e.getMessage());
        reject(call, e.getMessage());
      }
    }, "labirint-host").start();
  }

  @PluginMethod
  public void joinHost(PluginCall call) {
    String code = call.getString("code", "");
    if (code == null || code.length() != 6) {
      call.reject("invalid room code");
      return;
    }
    stopInternal();
    roomCode = code.toUpperCase();
    running = true;
    new Thread(() -> {
      try {
        Endpoint found = discover(roomCode);
        if (found == null) throw new IOException("комната не найдена в Wi-Fi сети");
        Socket s = new Socket(found.address, found.port);
        attachSocket(s);
        resolve(call);
      } catch (Exception e) {
        emitStatus("error", "Подключение: " + e.getMessage());
        reject(call, e.getMessage());
      }
    }, "labirint-join").start();
  }

  @PluginMethod
  public void send(PluginCall call) {
    String data = call.getString("data", "");
    try {
      BufferedWriter w = writer;
      if (!running || w == null) {
        call.reject("not connected");
        return;
      }
      synchronized (this) {
        w.write(data);
        w.newLine();
        w.flush();
      }
      resolve(call);
    } catch (Exception e) {
      reject(call, e.getMessage());
    }
  }

  @PluginMethod
  public void stop(PluginCall call) {
    stopInternal();
    resolve(call);
  }

  private void startDiscoveryResponder(int tcpPort) {
    new Thread(() -> {
      try {
        discovery = new DatagramSocket(DISCOVERY_PORT);
        discovery.setBroadcast(true);
        byte[] buffer = new byte[128];
        while (running) {
          DatagramPacket p = new DatagramPacket(buffer, buffer.length);
          discovery.receive(p);
          String msg = new String(p.getData(), p.getOffset(), p.getLength(), StandardCharsets.UTF_8);
          if (!msg.equals(PREFIX + roomCode)) continue;
          byte[] answer = ("LABIRINT_HERE|" + roomCode + "|" + tcpPort).getBytes(StandardCharsets.UTF_8);
          DatagramPacket response = new DatagramPacket(answer, answer.length, p.getAddress(), p.getPort());
          discovery.send(response);
          emitStatus("discovered", "Игрок найден");
        }
      } catch (Exception ignored) {
        // Socket closes when the room stops.
      }
    }, "labirint-discovery").start();
  }

  private Endpoint discover(String code) throws Exception {
    DatagramSocket ds = new DatagramSocket();
    ds.setBroadcast(true);
    ds.setSoTimeout(5000);
    byte[] query = (PREFIX + code).getBytes(StandardCharsets.UTF_8);
    DatagramPacket packet = new DatagramPacket(query, query.length,
        InetAddress.getByName("255.255.255.255"), DISCOVERY_PORT);
    ds.send(packet);
    byte[] buffer = new byte[128];
    try {
      while (true) {
        DatagramPacket answer = new DatagramPacket(buffer, buffer.length);
        ds.receive(answer);
        String msg = new String(answer.getData(), answer.getOffset(), answer.getLength(), StandardCharsets.UTF_8);
        String[] parts = msg.split("\\|");
        if (parts.length == 3 && parts[0].equals("LABIRINT_HERE") && parts[1].equals(code)) {
          int port = Integer.parseInt(parts[2]);
          ds.close();
          return new Endpoint(answer.getAddress(), port);
        }
      }
    } catch (SocketTimeoutException e) {
      ds.close();
      return null;
    }
  }

  private void attachSocket(Socket s) throws IOException {
    socket = s;
    writer = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8));
    emitStatus("connected", "Телефон подключён");
    new Thread(() -> {
      try {
        BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        String line;
        while (running && (line = reader.readLine()) != null) {
          final String data = line;
          main.post(() -> {
            JSObject ret = new JSObject();
            ret.put("data", data);
            notifyListeners("networkMessage", ret);
          });
        }
      } catch (Exception ignored) {
        // Connection closed.
      } finally {
        emitStatus("disconnected", "Связь потеряна");
      }
    }, "labirint-socket-reader").start();
  }

  private void emitStatus(String type, String message) {
    main.post(() -> {
      JSObject ret = new JSObject();
      ret.put("type", type);
      ret.put("message", message);
      notifyListeners("networkStatus", ret);
    });
  }

  private void resolve(PluginCall call) {
    main.post(call::resolve);
  }

  private void reject(PluginCall call, String message) {
    main.post(() -> call.reject(message == null ? "network error" : message));
  }

  private synchronized void stopInternal() {
    running = false;
    try { if (discovery != null) discovery.close(); } catch (Exception ignored) {}
    try { if (server != null) server.close(); } catch (Exception ignored) {}
    try { if (socket != null) socket.close(); } catch (Exception ignored) {}
    discovery = null;
    server = null;
    socket = null;
    writer = null;
  }

  @Override
  protected void handleOnDestroy() {
    stopInternal();
    super.handleOnDestroy();
  }
}
