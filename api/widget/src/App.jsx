import React from "react";
import Chatbot from "./components/Chatbot";

function App() {
  return (
    <Chatbot
      apiBaseUrl="http://localhost:8080"
      title="ChatBot"
      subtitle="Hello there! 👋 It's nice to meet you!"
      position="bottom-right" // or "bottom-left"
    />
  );
}

export default App;
