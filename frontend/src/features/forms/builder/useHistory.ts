import { useCallback, useReducer } from "react";

interface State<T> {
  past: T[];
  present: T;
  future: T[];
}

type Action<T> = { type: "set"; value: T } | { type: "undo" } | { type: "redo" } | { type: "reset"; value: T };

const LIMIT = 100;

const reducer = <T,>(state: State<T>, action: Action<T>): State<T> => {
  switch (action.type) {
    case "set":
      if (Object.is(action.value, state.present)) return state;
      return { past: [...state.past, state.present].slice(-LIMIT), present: action.value, future: [] };
    case "undo":
      if (!state.past.length) return state;
      return { past: state.past.slice(0, -1), present: state.past.at(-1)!, future: [state.present, ...state.future] };
    case "redo":
      if (!state.future.length) return state;
      return { past: [...state.past, state.present], present: state.future[0], future: state.future.slice(1) };
    case "reset":
      return { past: [], present: action.value, future: [] };
  }
};

/** A value with undo and redo (every builder edit is one step). */
export const useHistory = <T,>(initial: T) => {
  const [state, dispatch] = useReducer(reducer<T>, { past: [], present: initial, future: [] });
  return {
    value: state.present,
    set: useCallback((value: T) => dispatch({ type: "set", value }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    redo: useCallback(() => dispatch({ type: "redo" }), []),
    reset: useCallback((value: T) => dispatch({ type: "reset", value }), []),
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
};
